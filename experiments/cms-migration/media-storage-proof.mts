import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { detectMime } from './media-integrity.mts';

type Mime = 'image/png' | 'image/jpeg' | 'image/webp';
type Metadata = { mime: Mime; bytes: number; sha256: string };
type Snapshot = Metadata & { filename: string };
type Decoder = (bytes: Buffer, options: { failOn: 'warning'; limitInputPixels: number }) => {
  metadata: () => Promise<{
    format?: string;
    width?: number;
    height?: number;
    pages?: number;
  }>;
  raw: () => {
    toBuffer: (options: { resolveWithObject: true }) => Promise<{
      data: Buffer;
      info: { width: number; height: number; channels: number };
    }>;
  };
};
const maxBytes = 64 * 1024 * 1024;
const maxPixels = 40_000_000;
const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const basename = /^ntc-[a-f0-9]{64}-[a-f0-9]{64}\.(?:png|jpg|webp)$/;
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const supported = (mime: unknown): mime is Mime =>
  typeof mime === 'string' && Object.hasOwn(extensions, mime);
const errorCode = (error: unknown): unknown =>
  error && typeof error === 'object' && 'code' in error ? error.code : undefined;

export async function decodeMedia(bytes: Buffer, mime: unknown, sharp: Decoder) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length === 0 ||
    bytes.length > maxBytes ||
    !supported(mime) ||
    detectMime(bytes) !== mime
  )
    throw new Error('Invalid media bytes or MIME');
  const image = sharp(bytes, { failOn: 'warning', limitInputPixels: maxPixels });
  const metadata = await image.metadata();
  const format = mime.slice('image/'.length);
  if (
    metadata.format !== format ||
    typeof metadata.width !== 'number' ||
    typeof metadata.height !== 'number' ||
    !Number.isSafeInteger(metadata.width) ||
    !Number.isSafeInteger(metadata.height) ||
    metadata.width < 1 ||
    metadata.height < 1 ||
    metadata.width * metadata.height > maxPixels ||
    (metadata.pages ?? 1) !== 1
  )
    throw new Error('Unsupported image dimensions or frames');
  // Full pixel decoding, not just header inspection. No image conversion is persisted.
  const decoded = await image.raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = decoded.info;
  if (
    width !== metadata.width ||
    height !== metadata.height ||
    ![1, 2, 3, 4].includes(channels) ||
    decoded.data.length !== width * height * channels
  )
    throw new Error('Decoded pixel size mismatch');
  return { width, height, mime, bytes: bytes.length, sha256: sha(bytes) };
}

function directory(root: string) {
  const path = resolve(root);
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe proof directory');
  return path;
}

function target(root: string, filename: string) {
  if (typeof filename !== 'string' || !basename.test(filename))
    throw new Error('Invalid proof storage name');
  return join(directory(root), filename);
}

function checkIdentity(filename: string, metadata: Metadata) {
  if (
    !basename.test(filename) ||
    !supported(metadata.mime) ||
    !filename.endsWith('-' + metadata.sha256 + '.' + extensions[metadata.mime])
  )
    throw new Error('Media revision identity mismatch');
}

function readStored(path: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > maxBytes)
    throw new Error('Unsafe stored file');
  const bytes = readFileSync(path);
  if (bytes.length !== stat.size) throw new Error('Stored size changed');
  return bytes;
}

function verify(path: string, metadata: Metadata) {
  const bytes = readStored(path);
  if (
    bytes.length !== metadata.bytes ||
    sha(bytes) !== metadata.sha256 ||
    detectMime(bytes) !== metadata.mime
  )
    throw new Error('Stored media conflict');
}

// Experimental local filesystem primitive only. Trusted isolated directory, not a public
// storage adapter. Never overwrite a destination or delete an existing object.
export async function storeProofMedia(
  root: string,
  filename: string,
  bytes: Buffer,
  mime: unknown,
  sharp: Decoder,
  failure: 'before-link' | 'after-link' | null = null,
) {
  const path = target(root, filename);
  const copy = Buffer.from(bytes);
  const metadata = await decodeMedia(copy, mime, sharp);
  checkIdentity(filename, metadata);
  if (![null, 'before-link', 'after-link'].includes(failure))
    throw new Error('Unknown proof failure injection');
  const temporary = join(directory(root), '.stage-' + randomUUID());
  let fd: number | undefined;
  let ownsTemporary = false;
  let created = false;
  try {
    fd = openSync(temporary, 'wx', 0o600);
    ownsTemporary = true;
    writeFileSync(fd, copy);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    if (failure === 'before-link') throw new Error('Injected failure before promotion');
    try {
      // Exclusive hard link on the same volume; rename could overwrite an existing object.
      linkSync(temporary, path);
      created = true;
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error;
    }
    if (failure === 'after-link') throw new Error('Injected uncertain promotion result');
    verify(path, metadata);
    return { state: created ? ('created' as const) : ('unchanged' as const), ...metadata };
  } finally {
    try {
      if (fd !== undefined) closeSync(fd);
    } finally {
      if (ownsTemporary) unlinkSync(temporary);
    }
  }
}

// Reconciliation of a supplied metadata snapshot, not an atomic database/storage snapshot.
// Unknown files and abandoned staging files are reported, never deleted.
export function reconcileProofMedia(root: string, expected: readonly Snapshot[]) {
  const base = directory(root);
  const rows = new Map<string, Snapshot>();
  for (const item of expected) {
    target(base, item.filename);
    checkIdentity(item.filename, item);
    if (
      !/^[a-f0-9]{64}$/.test(item.sha256) ||
      !Number.isSafeInteger(item.bytes) ||
      item.bytes < 1 ||
      item.bytes > maxBytes ||
      rows.has(item.filename)
    )
      throw new Error('Invalid or duplicate metadata snapshot');
    rows.set(item.filename, item);
  }
  const report: Record<'verified' | 'missing' | 'conflicting' | 'orphaned' | 'unexpected', string[]> = {
    verified: [],
    missing: [],
    conflicting: [],
    orphaned: [],
    unexpected: [],
  };
  for (const [filename, item] of rows) {
    try {
      verify(join(base, filename), item);
      report.verified.push(filename);
    } catch (error) {
      report[errorCode(error) === 'ENOENT' ? 'missing' : 'conflicting'].push(filename);
    }
  }
  for (const filename of readdirSync(base).sort()) {
    if (rows.has(filename)) continue;
    report[basename.test(filename) ? 'orphaned' : 'unexpected'].push(filename);
  }
  return report;
}
