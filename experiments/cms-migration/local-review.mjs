// Evidência local complementar. Não executa migrations, deploy ou GitHub Actions.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const root = resolve(import.meta.dirname, '../..');
const folder = 'experiments/cms-migration';
const [major, minor, patch] = process.versions.node.split('.').map(Number);
if (major !== 24 || minor < 22 || (minor === 22 && patch < 3)) {
  throw new Error('Use Node 24.22.3 ou posterior da linha 24 (CI: 24.23.0).');
}
if (
  process.argv.length !== 2 ||
  process.env.CI ||
  process.env.GITHUB_ACTIONS ||
  process.env.VERCEL
) {
  throw new Error('Roteiro exclusivamente local, sem argumentos.');
}

function git(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) throw new Error('Consulta Git falhou.');
  return result.stdout.trim();
}
const head = git(['rev-parse', 'HEAD']);
if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('SHA inválido.');
const clean = () => git(['status', '--porcelain=v1', '--untracked-files=all']) === '';
if (!clean()) throw new Error('Checkout com alterações. Não atribuir testes a SHA diferente.');

const tests = [
  'reconciliation.test.mjs',
  'route-reconciliation.test.mjs',
  'institutional-reconciliation.test.mjs',
  'semantic-transformation.test.mjs',
  'import-review.test.mjs',
  'synthetic-import.test.mjs',
  'effective-posts.test.mjs',
  'effective-pages.test.mjs',
  'specialized-pages.test.mjs',
  'media-integrity.test.mjs',
  'identity-plan.test.mjs',
  'payload-contract.test.mjs',
  'synthetic-batch.test.mjs',
  'source-resolution.test.mjs',
  'persistent-identities.test.mjs',
  'media-storage-proof.test.mjs',
  'institutional-import.test.mjs',
  'provenance-proof.test.mjs',
  'persisted-projection.test.mjs',
  'relation-resolution.test.mjs',
  'import-authorization.test.mjs',
  'import-preflight.test.mjs',
  'owner-assignment-review.test.mjs',
];
const reports = [
  'reconciliation-cli.mjs',
  'institutional-reconciliation-cli.mjs',
  'semantic-transformation-cli.mjs',
  'import-review-cli.mjs',
  'effective-posts-cli.mjs',
  'effective-pages-cli.mjs',
  'specialized-pages-cli.mjs',
  'media-integrity-cli.mjs',
  'identity-plan-cli.mjs',
  'payload-contract-cli.mjs',
  'media-decode-cli.mjs',
];
const evidence = {
  schemaVersion: 1,
  head,
  platform: process.platform,
  architecture: process.arch,
  node: process.versions.node,
  startedAt: new Date().toISOString(),
  scope: 'local-complementary-no-database',
  steps: [],
  passed: false,
  ciApproved: false,
  databaseTested: false,
};

function run(label, args, report = false) {
  console.log('Verificação: ' + label);
  const start = Date.now();
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    windowsHide: true,
    encoding: 'utf8',
    stdio: report ? ['ignore', 'pipe', 'inherit'] : ['ignore', 'inherit', 'inherit'],
    maxBuffer: 32 * 1024 * 1024,
  });
  const step = {
    label,
    exitCode: result.status,
    durationMs: Date.now() - start,
    passed: !result.error && result.status === 0 && !result.signal,
  };
  if (report && step.passed) {
    try {
      const data = JSON.parse(result.stdout);
      if (data.readyForImport !== false) throw new Error('Unexpected authorization');
      if (label === 'media-integrity-cli.mjs') {
        if (data.integrityPassed !== true) throw new Error('Media integrity failed');
        step.mediaSummary = data.summary;
      }
      if (label === 'media-decode-cli.mjs') {
        const summary = data.summary;
        if (
          summary.errors !== 0 ||
          summary.authorized !== 0 ||
          summary.decoded + summary.incompatible !== summary.files
        ) {
          throw new Error('Media decoding evidence failed');
        }
        step.mediaDecodeSummary = summary;
      }
      if (label === 'identity-plan-cli.mjs') {
        if (data.summary.errors || data.summary.blocked !== data.summary.records) {
          throw new Error('Identity review failed');
        }
        step.identitySummary = data.summary;
      }
      if (label === 'payload-contract-cli.mjs') {
        if (data.summary.blocked !== data.summary.records) {
          throw new Error('Unexpected writable contract');
        }
        step.payloadContractSummary = data.summary;
        if (
          data.sourceResolution?.readyForImport !== false ||
          data.sourceResolution.summary.authorized !== 0 ||
          data.sourceResolution.summary.records !== data.summary.records ||
          data.sourceResolution.enrichedIdentityFingerprint !== data.identityFingerprint
        ) {
          throw new Error('Source resolution mismatch');
        }
        step.sourceResolutionSummary = data.sourceResolution.summary;
        const identities = data.persistentIdentities;
        if (
          identities?.readyForImport !== false ||
          identities.summary.authorized !== 0 ||
          identities.summary.records !== data.summary.records ||
          identities.identityFingerprint !== data.identityFingerprint ||
          identities.contractFingerprint !== data.contractFingerprint ||
          identities.summary.newSlugProposals !== data.sourceResolution.summary.slugDecisions ||
          identities.summary.mediaIdentities !==
            data.sourceResolution.summary.mediaIdentityDecisions
        ) {
          throw new Error('Persistent identity review mismatch');
        }
        step.persistentIdentitySummary = identities.summary;
        const batch = data.institutionalBatch;
        if (
          batch?.readyForImport !== false ||
          batch.summary.authorized !== 0 ||
          batch.summary.records !== data.summary.records ||
          batch.summary.blocked !== data.summary.records ||
          batch.summary.topLevelRelations !== data.summary.symbolicRelations ||
          batch.contractFingerprint !== data.contractFingerprint ||
          batch.proposalFingerprint !== identities.proposalFingerprint ||
          batch.schemaFingerprint !== data.schemaFingerprint
        ) {
          throw new Error('Institutional import batch mismatch');
        }
        step.institutionalBatchSummary = batch.summary;
        const preflight = data.importPreflight;
        if (
          preflight?.readyForImport !== false ||
          preflight.summary.authorized !== 0 ||
          preflight.summary.records !== batch.summary.records ||
          preflight.summary.blocked !== batch.summary.blocked ||
          preflight.records.length !== batch.operations.length ||
          preflight.batchFingerprint !== batch.batchFingerprint ||
          preflight.proposalFingerprint !== identities.proposalFingerprint ||
          preflight.summary.incompatibleMedia !== identities.summary.incompatibleMedia ||
          preflight.summary.recordsWithPendingFields !== data.summary.recordsWithPendingFields ||
          preflight.summary.unresolved !== batch.unresolved.length ||
          preflight.summary.deferred !== batch.deferred.length ||
          preflight.records.some(
            (row, index) =>
              row.id !== batch.operations[index].id ||
              row.state !== 'blocked' ||
              row.candidateFingerprint !== batch.operations[index].candidateFingerprint,
          )
        ) {
          throw new Error('Import preflight mismatch');
        }
        step.importPreflightSummary = preflight.summary;
        const ownerTemplate = data.ownerAssignmentTemplate;
        const expectedOwners = preflight.records.filter((row) =>
          row.directReasons.includes('pending:owner'),
        );
        if (
          ownerTemplate?.state !== 'unassigned-template' ||
          ownerTemplate.scope !== 'owner-assignment-review-only' ||
          ownerTemplate.readyForImport !== false ||
          ownerTemplate.authorized !== 0 ||
          ownerTemplate.targetFingerprint !== null ||
          ownerTemplate.batchFingerprint !== batch.batchFingerprint ||
          ownerTemplate.preflightFingerprint !== preflight.preflightFingerprint ||
          ownerTemplate.assignments.length !== expectedOwners.length ||
          ownerTemplate.assignments.some(
            (row, i) =>
              row.id !== expectedOwners[i].id ||
              row.candidateFingerprint !== expectedOwners[i].candidateFingerprint ||
              row.ownerAccountId !== null,
          )
        ) {
          throw new Error('Owner assignment template mismatch');
        }
        step.ownerAssignmentSummary = {
          unassigned: ownerTemplate.assignments.length,
          authorized: 0,
        };
      }
    } catch {
      step.passed = false;
    }
  }
  evidence.steps.push(step);
  console.log(step.passed ? 'OK' : 'FALHA');
}

for (const name of tests) run(name, ['--test', folder + '/' + name]);
for (const name of reports) run(name, [folder + '/' + name], true);
run('Prettier fixado — repositório inteiro', ['scripts/check-format.mjs']);
evidence.finishedAt = new Date().toISOString();
evidence.checkoutUnchanged = clean() && git(['rev-parse', 'HEAD']) === head;
evidence.passed = evidence.checkoutUnchanged && evidence.steps.every((step) => step.passed);
const destination = join(root, '.local', 'cms-import-review');
mkdirSync(destination, { recursive: true });
const file = join(destination, head.slice(0, 12) + '-' + randomUUID() + '.json');
writeFileSync(file, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
console.log('Relatório local: ' + file);
console.log('Resultado complementar: ' + (evidence.passed ? 'OK' : 'FALHA'));
console.log('CI obrigatório e PostgreSQL real não homologados por este roteiro.');
if (!evidence.passed) process.exitCode = 1;
