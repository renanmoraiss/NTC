/**
 * Exceção de risco estritamente limitada ao GHSA-fc5q-39xc-vjpf.
 * Esta política NÃO corrige a vulnerabilidade. Sua aprovação cabe ao mantenedor
 * e a exceção expira automaticamente.
 */
export const POLICY = Object.freeze({
  advisory: 'GHSA-fc5q-39xc-vjpf',
  advisoryUrl: 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf',
  expiresAt: '2026-12-17T00:00:00Z',
  maxAffected: 16,
  // Metavulnerabilidades conhecidas propagadas do mesmo aviso de picomatch.
  allowedNames: Object.freeze([
    'picomatch',
    'fdir',
    'tinyglobby',
    'vite',
    'vitest',
    'micromatch',
    'fast-glob',
    '@next/eslint-plugin-next',
    'eslint-config-next',
    '@typescript-eslint/typescript-estree',
    '@typescript-eslint/parser',
    '@typescript-eslint/eslint-plugin',
    '@typescript-eslint/type-utils',
    '@typescript-eslint/utils',
    'typescript-eslint',
    'eslint-import-resolver-typescript',
  ]),
  picomatchVersions: Object.freeze(['2.3.2', '4.0.7']),
  // Versões e caminhos auditados do lockfile: qualquer mudança exige nova revisão.
  allowedNodes: Object.freeze({
    'node_modules/@next/eslint-plugin-next': '16.4.6',
    'node_modules/@typescript-eslint/eslint-plugin': '8.72.2',
    'node_modules/@typescript-eslint/parser': '8.72.2',
    'node_modules/@typescript-eslint/type-utils': '8.72.2',
    'node_modules/@typescript-eslint/typescript-estree': '8.72.2',
    'node_modules/@typescript-eslint/utils': '8.72.2',
    'node_modules/eslint-config-next': '16.4.6',
    'node_modules/eslint-import-resolver-typescript': '3.10.1',
    'node_modules/fast-glob': '3.3.1',
    'node_modules/micromatch': '4.0.8',
    'node_modules/picomatch': '2.3.2',
    'node_modules/tinyglobby': '0.2.17',
    'node_modules/tinyglobby/node_modules/fdir': '6.5.0',
    'node_modules/tinyglobby/node_modules/picomatch': '4.0.7',
    'node_modules/typescript-eslint': '8.72.2',
    'node_modules/vite': '8.3.8',
    'node_modules/vite/node_modules/picomatch': '4.0.7',
    'node_modules/vitest': '5.1.0',
    'node_modules/vitest/node_modules/picomatch': '4.0.7',
  }),
});

function validReport(report) {
  return (
    report !== null &&
    typeof report === 'object' &&
    report.auditReportVersion === 2 &&
    report.vulnerabilities !== null &&
    typeof report.vulnerabilities === 'object' &&
    !Array.isArray(report.vulnerabilities) &&
    report.metadata?.vulnerabilities?.total !== undefined
  );
}

/**
 * Falha de forma segura se qualquer fonte, pacote, versão, nó ou cadeia mudar.
 * Todos os pacotes afetados devem estar marcados como exclusivos de desenvolvimento
 * no lockfile. Nenhuma severidade desconhecida ou nova é ignorada.
 */
export function assessFullAudit(report, lockfile, now = new Date()) {
  const failures = [];
  if (!validReport(report)) {
    return {
      accepted: false,
      clean: false,
      failures: ['Relatório npm audit ausente ou inválido.'],
    };
  }

  const vulnerabilities = report.vulnerabilities;
  const names = Object.keys(vulnerabilities);
  const totals = report.metadata.vulnerabilities;
  const total = totals.total;
  const severities = ['info', 'low', 'moderate', 'high', 'critical'];
  if (
    !Number.isInteger(total) ||
    total < 0 ||
    severities.some((severity) => !Number.isInteger(totals[severity]) || totals[severity] < 0) ||
    severities.reduce((sum, severity) => sum + totals[severity], 0) !== total
  ) {
    failures.push('Contagens de severidade ausentes ou inconsistentes no npm audit.');
  }
  if (total !== names.length) {
    failures.push('Total de vulnerabilidades difere dos registros detalhados.');
  }
  for (const severity of severities) {
    const count = names.filter((name) => vulnerabilities[name]?.severity === severity).length;
    if (count !== totals[severity]) {
      failures.push('Contagem de severidade incompatível: ' + severity);
    }
  }

  if (names.length === 0 && total === 0 && failures.length === 0) {
    return { accepted: true, clean: true, failures: [] };
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    failures.push('Data de verificação inválida.');
  } else if (now.getTime() >= Date.parse(POLICY.expiresAt)) {
    failures.push('Exceção expirada: nova revisão e autorização obrigatórias.');
  }

  if (names.length > POLICY.maxAffected) {
    failures.push('Aumento da quantidade de pacotes afetados além do limite autorizado.');
  }
  if (!names.includes('picomatch')) {
    failures.push('picomatch não aparece como causa primária dos achados.');
  }
  if (!lockfile || !lockfile.packages || typeof lockfile.packages !== 'object') {
    failures.push('Lockfile npm inválido ou não disponível.');
    return { accepted: false, clean: false, failures };
  }

  const allowed = new Set(POLICY.allowedNames);
  const trace = new Map();
  const visit = (name, visiting = new Set()) => {
    if (trace.has(name)) return trace.get(name);
    if (name === 'picomatch') return true;
    if (visiting.has(name)) return false;
    const record = vulnerabilities[name];
    if (!record || !Array.isArray(record.via)) return false;
    visiting.add(name);
    const next = record.via.filter((entry) => typeof entry === 'string');
    const allLeadToRoot =
      next.length > 0 && next.every((entry) => vulnerabilities[entry] && visit(entry, visiting));
    visiting.delete(name);
    trace.set(name, allLeadToRoot);
    return allLeadToRoot;
  };

  for (const name of names) {
    const record = vulnerabilities[name];
    if (!allowed.has(name)) failures.push('Pacote não autorizado na exceção: ' + name);
    if (!record || record.name !== name || !Array.isArray(record.via)) {
      failures.push('Registro inválido ou incompleto para ' + name);
      continue;
    }

    if (record.severity !== 'high') {
      failures.push('Severidade inesperada para ' + name + ': ' + record.severity);
    }

    const advisories = record.via.filter((entry) => entry && typeof entry === 'object');
    if (name === 'picomatch') {
      if (
        advisories.length !== 1 ||
        advisories[0].name !== 'picomatch' ||
        advisories[0].url !== POLICY.advisoryUrl ||
        advisories[0].severity !== 'high'
      ) {
        failures.push('O aviso de picomatch não coincide exatamente com a única exceção.');
      }
    } else {
      if (advisories.length) {
        failures.push('Novo aviso primário não autorizado em ' + name);
      }
      if (!visit(name)) {
        failures.push('Cadeia de dependências não leva exclusivamente a picomatch: ' + name);
      }
    }

    if (!Array.isArray(record.nodes) || record.nodes.length === 0) {
      failures.push('Nós npm ausentes para ' + name);
      continue;
    }

    for (const node of record.nodes) {
      const installed = typeof node === 'string' ? lockfile.packages[node] : undefined;
      if (!installed || installed.dev !== true) {
        failures.push('Dependência não exclusivamente dev ou ausente do lockfile: ' + node);
      }
      const approvedVersion = POLICY.allowedNodes[node];
      if (!approvedVersion || installed?.version !== approvedVersion) {
        failures.push('Caminho ou versão não revisados para a exceção: ' + node);
      }
      if (
        name === 'picomatch' &&
        installed &&
        !POLICY.picomatchVersions.includes(installed.version)
      ) {
        failures.push('Versão picomatch não revisada: ' + installed.version);
      }
    }
  }

  return { accepted: failures.length === 0, clean: false, failures };
}

export function assessProductionAudit(report) {
  if (!validReport(report)) return { safe: false, failures: ['Auditoria de produção inválida.'] };
  const names = Object.keys(report.vulnerabilities);
  const counts = report.metadata.vulnerabilities;
  const severities = ['info', 'low', 'moderate', 'high', 'critical'];
  const validCounts =
    Number.isInteger(counts.total) &&
    counts.total >= 0 &&
    severities.every((severity) => Number.isInteger(counts[severity]) && counts[severity] === 0);
  if (names.length || !validCounts || counts.total !== 0) {
    return {
      safe: false,
      failures: ['Dependências de produção apresentam vulnerabilidades: ' + names.join(', ')],
    };
  }
  return { safe: true, failures: [] };
}
