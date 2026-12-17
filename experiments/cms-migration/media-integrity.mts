import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type ManifestEntry = { filename?: unknown; sha256?: unknown; gitSha?: unknown; bytes?: unknown };
type Reference = { src: unknown; alt?: unknown; required?: boolean };
type Mime = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | 'image/avif';
type AuditedFile = {
  filename: string;
  bytes: number;
  sha256: string;
  gitSha: string;
  mime: Mime | null;
  integrityPassed: boolean;
  cmsCompatible: boolean;
  rights: 'unverified';
  credit: null;
};
type AuditError = { code: string; filename: unknown };
type ReferenceStatus = 'invalid-reference' | 'not-verified' | 'integrity-failed' | 'verified';

const pathPattern =
  /^web\/public\/images\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:png|jpe?g|gif|webp|avif)$/;
const validPath = (path: unknown): path is string =>
  typeof path === 'string' && pathPattern.test(path) && !path.includes('..');
const maxBytes = 64 * 1024 * 1024;
const supported = new Set<Mime>(['image/jpeg', 'image/png', 'image/webp']);
const digest = (algorithm: 'sha256' | 'sha1', bytes: Buffer) =>
  createHash(algorithm).update(bytes).digest('hex');

export function readAsset(root: string, filename: unknown): Buffer {
  if (!validPath(filename)) throw new Error('invalid-path');
  let path = resolve(root);
  const parts = filename.split('/');
  for (const [index, part] of parts.entries()) {
    path = join(path, part);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new Error('symlink-rejected');
    if (index === parts.length - 1) {
      if (!stat.isFile() || stat.size > maxBytes) throw new Error('invalid-file');
    } else if (!stat.isDirectory()) throw new Error('invalid-directory');
  }
  const bytes = readFileSync(path);
  if (bytes.length > maxBytes) throw new Error('invalid-file');
  return bytes;
}

export function detectMime(bytes: Buffer): Mime | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return 'image/png';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  if (
    bytes.toString('ascii', 4, 8) === 'ftyp' &&
    ['avif', 'avis'].includes(bytes.toString('ascii', 8, 12))
  )
    return 'image/avif';
  return null;
}

const expectedMime = (path: string) => {
  const ext = path.split('.').at(-1);
  return 'image/' + (ext === 'jpg' || ext === 'jpeg' ? 'jpeg' : ext);
};
const altValid = (value: unknown) =>
  typeof value === 'string' &&
  !!value.trim() &&
  value.trim().toLowerCase() !== 'null' &&
  value.length <= 500;

function hasErrorCode(cause: unknown, code: string): boolean {
  return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === code;
}

export function auditMedia<Ref extends Reference>(
  manifest: readonly (ManifestEntry | null | undefined)[],
  references: readonly Ref[],
  read: (filename: string) => unknown,
) {
  const files: AuditedFile[] = [];
  const errors: AuditError[] = [];
  const byPath = new Map<string, AuditedFile>();
  const seen = new Set<string>();
  const hashes = new Map<string, string[]>();
  const error = (code: string, filename: unknown) => errors.push({ code, filename });
  for (const item of manifest) {
    const filename = item?.filename;
    if (!item || !validPath(filename)) {
      error('invalid-manifest-path', filename ?? null);
      continue;
    }
    const folded = filename.toLowerCase();
    if (seen.has(folded)) {
      error('duplicate-manifest-path', filename);
      continue;
    }
    seen.add(folded);
    const validSha = typeof item.sha256 === 'string' && /^[a-f0-9]{64}$/.test(item.sha256);
    const validGit = typeof item.gitSha === 'string' && /^[a-f0-9]{40}$/.test(item.gitSha);
    if (
      (!validSha && !validGit) ||
      (Object.hasOwn(item, 'sha256') && !validSha) ||
      (Object.hasOwn(item, 'gitSha') && !validGit) ||
      typeof item.bytes !== 'number' ||
      !Number.isSafeInteger(item.bytes) ||
      item.bytes < 1 ||
      item.bytes > maxBytes
    ) {
      error('invalid-manifest-metadata', filename);
      continue;
    }
    let bytes: Buffer;
    try {
      const candidate = read(filename);
      if (!Buffer.isBuffer(candidate) || candidate.length > maxBytes) throw new Error('invalid-file');
      bytes = candidate;
    } catch (cause) {
      error(hasErrorCode(cause, 'ENOENT') ? 'missing-file' : 'unreadable-file', filename);
      continue;
    }
    const sha256 = digest('sha256', bytes);
    const gitSha = digest(
      'sha1',
      Buffer.concat([Buffer.from('blob ' + bytes.length + '\0'), bytes]),
    );
    const mime = detectMime(bytes);
    const problems: string[] = [];
    if (item.bytes !== bytes.length) problems.push('size-mismatch');
    if ((validSha && item.sha256 !== sha256) || (validGit && item.gitSha !== gitSha))
      problems.push('digest-mismatch');
    if (mime !== expectedMime(filename)) problems.push('signature-mismatch');
    for (const code of problems) error(code, filename);
    const file: AuditedFile = {
      filename,
      bytes: bytes.length,
      sha256,
      gitSha,
      mime,
      integrityPassed: problems.length === 0,
      cmsCompatible: mime !== null && supported.has(mime),
      rights: 'unverified',
      credit: null,
    };
    files.push(file);
    byPath.set(filename, file);
    if (file.integrityPassed) {
      const group = hashes.get(sha256) ?? [];
      group.push(filename);
      hashes.set(sha256, group);
    }
  }

  const reviewed = references.map((reference) => {
    const filename = typeof reference.src === 'string' ? 'web/public' + reference.src : null;
    const file = validPath(filename) ? byPath.get(filename) : null;
    let status: ReferenceStatus;
    if (!validPath(filename)) status = 'invalid-reference';
    else if (!file) status = 'not-verified';
    else if (!file.integrityPassed) status = 'integrity-failed';
    else status = 'verified';
    if (reference.required && status !== 'verified')
      error('required-reference-unverified', filename);
    return {
      ...reference,
      filename,
      status,
      sha256: file?.integrityPassed ? file.sha256 : null,
      cmsCompatible: file?.integrityPassed ? file.cmsCompatible : null,
      altStatus: altValid(reference.alt) ? 'present' : 'review-required',
      rights: 'unverified',
    };
  });
  const duplicates = [...hashes.entries()]
    .filter(([, paths]) => paths.length > 1)
    .map(([sha256, paths]) => ({ sha256, paths }));
  return {
    readyForImport: false as const,
    integrityPassed: errors.length === 0,
    summary: {
      manifestEntries: manifest.length,
      verifiedFiles: files.filter((file) => file.integrityPassed).length,
      incompatibleFiles: files.filter((file) => file.integrityPassed && !file.cmsCompatible).length,
      duplicateGroups: duplicates.length,
      references: reviewed.length,
      unverifiedReferences: reviewed.filter((reference) => reference.status !== 'verified').length,
      altReviewReferences: reviewed.filter((reference) => reference.altStatus === 'review-required')
        .length,
      rightsUnverifiedFiles: files.length,
      errors: errors.length,
    },
    files,
    references: reviewed,
    duplicates,
    errors,
  };
}
