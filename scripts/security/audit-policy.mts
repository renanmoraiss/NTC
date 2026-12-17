const severities = ['info', 'low', 'moderate', 'high', 'critical'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Rejeita qualquer achado ou relatório incompleto, sem exceções. */
export function assessAudit(report: unknown): { safe: boolean; failures: string[] } {
  if (
    !isRecord(report) ||
    report.auditReportVersion !== 2 ||
    report.error ||
    !isRecord(report.vulnerabilities) ||
    !isRecord(report.metadata) ||
    !isRecord(report.metadata.vulnerabilities)
  ) {
    return { safe: false, failures: ['Relatório npm audit ausente ou inválido.'] };
  }

  const counts = report.metadata.vulnerabilities;
  const names = Object.keys(report.vulnerabilities);
  const failures: string[] = [];
  const total = counts.total;
  const values = severities.map((severity) => counts[severity]);

  if (
    !validCount(total) ||
    !values.every(validCount) ||
    values.reduce((sum, value) => sum + value, 0) !== total ||
    total !== names.length
  ) {
    failures.push('Contagens de severidade ausentes ou inconsistentes no npm audit.');
  }

  if (names.length || total !== 0) {
    failures.push('Dependências apresentam vulnerabilidades: ' + names.join(', '));
  }

  return { safe: failures.length === 0, failures };
}
