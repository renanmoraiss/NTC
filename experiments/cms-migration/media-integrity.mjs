import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const pathPattern =
  /^web\/public\/images\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:png|jpe?g|gif|webp|avif)$/;
const validPath = (path) =>
  typeof path === 'string' && pathPattern.test(path) && !path.includes('..');
const maxBytes = 64 * 1024 * 1024;
const supported = new Set(['image/jpeg', 'image/png', 'image/webp']);
const digest = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');

export function readAsset(root, filename) {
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

export function detectMime(bytes) {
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

const expectedMime = (path) => {
  const ext = path.split('.').at(-1);
  return 'image/' + (ext === 'jpg' || ext === 'jpeg' ? 'jpeg' : ext);
};
const altValid = (value) =>
  typeof value === 'string' &&
  !!value.trim() &&
  value.trim().toLowerCase() !== 'null' &&
  value.length <= 500;

export function auditMedia(manifest, references, read) {
  const files = [];
  const errors = [];
  const byPath = new Map();
  const seen = new Set();
  const hashes = new Map();
  const error = (code, filename) => errors.push({ code, filename });
  for (const item of manifest) {
    const filename = item?.filename;
    if (!validPath(filename)) {
      error('invalid-manifest-path', filename ?? null);
      continue;
    }
    const folded = filename.toLowerCase();
    if (seen.has(folded)) {
      error('duplicate-manifest-path', filename);
      continue;
    }
    seen.add(folded);
    const validSha = /^[a-f0-9]{64}$/.test(item.sha256 ?? '');
    const validGit = /^[a-f0-9]{40}$/.test(item.gitSha ?? '');
    if (
      (!validSha && !validGit) ||
      (Object.hasOwn(item, 'sha256') && !validSha) ||
      (Object.hasOwn(item, 'gitSha') && !validGit) ||
      !Number.isSafeInteger(item.bytes) ||
      item.bytes < 1 ||
      item.bytes > maxBytes
    ) {
      error('invalid-manifest-metadata', filename);
      continue;
    }
    let bytes;
    try {
      bytes = read(filename);
      if (!Buffer.isBuffer(bytes) || bytes.length > maxBytes) throw new Error('invalid-file');
    } catch (cause) {
      error(cause?.code === 'ENOENT' ? 'missing-file' : 'unreadable-file', filename);
      continue;
    }
    const sha256 = digest('sha256', bytes);
    const gitSha = digest(
      'sha1',
      Buffer.concat([Buffer.from('blob ' + bytes.length + '\0'), bytes]),
    );
    const mime = detectMime(bytes);
    const problems = [];
    if (item.bytes !== bytes.length) problems.push('size-mismatch');
    if ((validSha && item.sha256 !== sha256) || (validGit && item.gitSha !== gitSha))
      problems.push('digest-mismatch');
    if (mime !== expectedMime(filename)) problems.push('signature-mismatch');
    for (const code of problems) error(code, filename);
    const file = {
      filename,
      bytes: bytes.length,
      sha256,
      gitSha,
      mime,
      integrityPassed: problems.length === 0,
      cmsCompatible: supported.has(mime),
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
    let status;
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
    readyForImport: false,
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
