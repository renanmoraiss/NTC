const severities = ['info', 'low', 'moderate', 'high', 'critical'];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Rejeita qualquer achado ou relatório incompleto, sem exceções. */
export function assessAudit(report) {
  if (
    !isRecord(report) ||
    report.auditReportVersion !== 2 ||
    report.error ||
    !isRecord(report.vulnerabilities) ||
    !isRecord(report.metadata?.vulnerabilities)
  ) {
    return { safe: false, failures: ['Relatório npm audit ausente ou inválido.'] };
  }

  const counts = report.metadata.vulnerabilities;
  const names = Object.keys(report.vulnerabilities);
  const failures = [];

  if (
    !Number.isInteger(counts.total) ||
    counts.total < 0 ||
    severities.some((severity) => !Number.isInteger(counts[severity]) || counts[severity] < 0) ||
    severities.reduce((sum, severity) => sum + counts[severity], 0) !== counts.total ||
    counts.total !== names.length
  ) {
    failures.push('Contagens de severidade ausentes ou inconsistentes no npm audit.');
  }

  if (names.length || counts.total !== 0) {
    failures.push('Dependências apresentam vulnerabilidades: ' + names.join(', '));
  }

  return { safe: failures.length === 0, failures };
}
