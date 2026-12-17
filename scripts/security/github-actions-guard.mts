import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APPROVED_ACTIONS = Object.freeze({
  'actions/checkout': '3d3c42e5aac5ba805825da76410c181273ba90b1', // v7.0.1
  'actions/setup-node': '949feb2413d6458794dcd2491c4babbbce0c15c1', // v7.1.0
  'actions/upload-artifact': 'cf430e030ddbb5b0abf93d22962f4752f3646cd9', // v7.0.2
});

function isApprovedAction(name: string): name is keyof typeof APPROVED_ACTIONS {
  return Object.hasOwn(APPROVED_ACTIONS, name);
}

/** O guard verifica o workflow revisado, sem executar YAML ou comandos de PRs. */
export function validateWorkflowSecurity(source: string): string[] {
  const errors: string[] = [];
  const lines = source.split(/\r?\n/);
  const permissionsStart = lines.findIndex((line) => line === 'permissions:');
  if (permissionsStart < 0) {
    errors.push('Permissões explícitas do GITHUB_TOKEN não declaradas.');
  } else {
    const permissionLines: string[] = [];
    for (const line of lines.slice(permissionsStart + 1)) {
      if (line.trim() && !/^\s/.test(line)) break;
      if (line.trim() && !line.trim().startsWith('#')) {
        permissionLines.push(line.trim());
      }
    }
    if (permissionLines.length !== 1 || permissionLines[0] !== 'contents: read') {
      errors.push('O GITHUB_TOKEN deve ter apenas contents: read.');
    }
  }

  if (/^\s*(?:pull_request_target|workflow_run):/m.test(source)) {
    errors.push('Triggers privilegiados não autorizados neste workflow.');
  }
  if (/^\s*[a-z-]+:\s*write(?:\s+#.*)?$/m.test(source)) {
    errors.push('Permissão de escrita não autorizada.');
  }

  let actionsFound = 0;
  for (const [i, line] of lines.entries()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('- uses:')) continue;
    actionsFound++;
    const ref = /^- uses:\s*([^\s#]+)(?:\s+#.*)?$/.exec(trimmed)?.[1];
    if (!ref) {
      errors.push('Referência de action inválida na linha ' + (i + 1));
      continue;
    }
    const separator = ref.lastIndexOf('@');
    const name = ref.slice(0, separator);
    const sha = ref.slice(separator + 1);
    if (!isApprovedAction(name) || APPROVED_ACTIONS[name] !== sha) {
      errors.push('Action não autorizada ou não fixada em SHA revisado: ' + ref);
      continue;
    }

    if (name === 'actions/checkout') {
      const stepIndent = line.length - line.trimStart().length;
      let end = i + 1;
      while (end < lines.length) {
        const other = lines[end];
        if (other === undefined) break;
        const indent = other.length - other.trimStart().length;
        if (indent === stepIndent && /^- (?:uses|run|name):/.test(other.trim())) break;
        if (other.trim() && indent < stepIndent) break;
        end++;
      }
      const checkoutStep = lines.slice(i + 1, end);
      if (!checkoutStep.some((line) => /^\s*persist-credentials:\s*false\s*$/.test(line))) {
        errors.push('Checkout deve desativar persist-credentials.');
      }
    }
  }
  if (actionsFound === 0) errors.push('Nenhuma action declarada para verificar.');
  return errors;
}

export function runWorkflowSecurityGuard(): void {
  const workflow = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../.github/workflows/ci.yml',
  );
  const errors = validateWorkflowSecurity(readFileSync(workflow, 'utf8'));
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      'Actions oficiais fixadas, checkout sem credenciais persistentes e token read-only.',
    );
  }
}
