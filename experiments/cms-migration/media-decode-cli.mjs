import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { auditMedia, readAsset } from './media-integrity.mjs';
import { decodeMedia } from './media-storage-proof.mjs';

const root = resolve(import.meta.dirname, '../..');
const manifest = JSON.parse(
  readFileSync(new URL('../../web/tests/fixtures/asset-manifest.json', import.meta.url), 'utf8'),
);
const audit = auditMedia(manifest, [], (path) => readAsset(root, path));
if (!audit.integrityPassed || audit.files.length !== manifest.length)
  throw new Error('Media integrity evidence required before decoding');
const files = [];
const issues = [];
for (const file of audit.files) {
  if (!file.cmsCompatible) {
    files.push({ filename: file.filename, status: 'incompatible-format' });
    continue;
  }
  try {
    const decoded = await decodeMedia(readAsset(root, file.filename), file.mime, sharp);
    if (decoded.sha256 !== file.sha256 || decoded.bytes !== file.bytes)
      throw new Error('Asset changed after integrity verification');
    files.push({ filename: file.filename, status: 'decoded', ...decoded });
  } catch {
    issues.push({ filename: file.filename, code: 'decode-or-integrity-failed' });
    files.push({ filename: file.filename, status: 'review-required' });
  }
}
const summary = {
  files: files.length,
  decoded: files.filter((file) => file.status === 'decoded').length,
  incompatible: files.filter((file) => file.status === 'incompatible-format').length,
  errors: issues.length,
  authorized: 0,
};
console.log(JSON.stringify({ readyForImport: false, summary, files, issues }, null, 2));
console.error('Decodificação: ' + JSON.stringify(summary));
for (const issue of issues) console.error(issue.code + ': ' + issue.filename);
if (issues.length || summary.files !== manifest.length) process.exitCode = 1;
