import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const jobs = [
  ['quality', 'NTC_LINUX_RESULT'],
  ['windows-e2e', 'NTC_WINDOWS_RESULT'],
  ['cms-foundation', 'NTC_CMS_RESULT'],
  ['postgres-infrastructure', 'NTC_POSTGRES_RESULT'],
  ['cms-admin-http', 'NTC_CMS_HTTP_RESULT'],
];

const artifacts = [
  ['browser-evidence', 'NTC_LINUX_ARTIFACT'],
  ['browser-evidence-windows', 'NTC_WINDOWS_ARTIFACT'],
  ['browser-evidence-windows-partners', 'NTC_PARTNERS_ARTIFACT'],
  ['postgres-evidence', 'NTC_POSTGRES_ARTIFACT'],
  ['browser-evidence-windows-about', 'NTC_ABOUT_ARTIFACT'],
  ['cms-persistence-evidence', 'NTC_CMS_PERSISTENCE_ARTIFACT'],
  ['cms-admin-http-evidence', 'NTC_CMS_HTTP_ARTIFACT'],
];

export function evaluateGate(environment) {
  const results = jobs.map(([name, key]) => ({
    name,
    passed: environment[key] === 'success',
  }));
  const ids = artifacts.map(([, key]) => environment[key]);
  const evidence = artifacts.map(([name], index) => ({
    name,
    passed:
      typeof ids[index] === 'string' &&
      /^[1-9][0-9]*$/.test(ids[index]) &&
      ids.indexOf(ids[index]) === ids.lastIndexOf(ids[index]),
  }));
  return {
    passed: [...results, ...evidence].every((item) => item.passed),
    jobs: results,
    artifacts: evidence,
  };
}

function main() {
  if (
    process.env.CI !== 'true' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.RUNNER_OS !== 'Linux' ||
    !process.env.GITHUB_STEP_SUMMARY
  ) {
    throw new Error('Gate exclusivo do CI hospedado.');
  }
  const result = evaluateGate(process.env);
  const lines = [
    '# Mandatory quality gate',
    '',
    'Resultado: ' + (result.passed ? 'success' : 'failure'),
    '',
    '| Job ou evidência | Resultado |',
    '| --- | --- |',
    ...[...result.jobs, ...result.artifacts].map(
      (item) => '| ' + item.name + ' | ' + (item.passed ? 'confirmed' : 'not-confirmed') + ' |',
    ),
    '',
    'O gate não substitui revisão humana nem homologação pós-merge.',
    '',
  ];
  const summary = lines.join('\n');
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
  console.log(summary);
  if (!result.passed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
