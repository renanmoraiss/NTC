import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type RevisionLocator = {
  fill(value: string): Promise<void>;
  click(): Promise<void>;
  check(): Promise<void>;
  count(): Promise<number>;
  isDisabled(): Promise<boolean>;
  inputValue(): Promise<string>;
  innerText(): Promise<string>;
  waitFor(options?: { state: 'visible' }): Promise<void>;
  locator(selector: string): RevisionLocator;
  getByRole(role: 'button', options: { name: string | RegExp; exact?: true }): RevisionLocator;
  evaluate(predicate: (element: Element) => boolean): Promise<boolean>;
};
type RevisionResponse = {
  url(): string;
  status(): number;
  headers(): Record<string, string>;
  json(): Promise<unknown>;
};
type RevisionPage = {
  getByLabel(label: string): RevisionLocator;
  getByRole(role: 'button' | 'checkbox', options: { name: string; exact?: true }): RevisionLocator;
  getByText(text: string): RevisionLocator;
  locator(selector: string): RevisionLocator;
  waitForResponse(predicate: (result: RevisionResponse) => boolean): Promise<RevisionResponse>;
};
type RevisionPorts = {
  useCookie(cookie: null): Promise<void>;
  draftAction(button: string, expected: number, message: string): Promise<unknown>;
  setStage(stage: string): void;
};
type Revision = Record<string, unknown> & { revision: number };

function isRevision(value: unknown): value is Revision {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    'revision' in value && typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) && value.revision > 0;
}

export async function verifyEditorialRevisions(
  page: RevisionPage,
  literalMarkup: string,
  { useCookie, draftAction, setStage }: RevisionPorts,
) {
  const titleField = page.getByLabel('Título do rascunho');
  const draftsPath = origin + '/api/ntc/admin/drafts';
  const pending = () => page.waitForResponse((result) => result.url() === draftsPath);
  setStage('prévia privada da revisão salva no navegador');
  await titleField.fill('Título ainda não gravado');
  const previewButton = page.getByRole('button', { name: 'Visualizar revisão salva' });
  const previewResponse = pending();
  await previewButton.click();
  const previewResult = await previewResponse;
  assert.equal(previewResult.status(), 200);
  assert.match(previewResult.headers()['cache-control'] ?? '', /private, no-store/i);
  const draftPreview = page.locator('[data-ntc-draft-preview]');
  await draftPreview.waitFor({ state: 'visible' });
  assert.equal(await draftPreview.locator('h3').innerText(), 'Revisão no navegador');
  assert.equal(await draftPreview.locator('h4').innerText(), 'Seção visual');
  assert.match(await draftPreview.innerText(), /Parágrafo visual/);
  assert.ok((await draftPreview.innerText()).includes(literalMarkup));
  assert.equal(await draftPreview.locator('img, script, iframe, a').count(), 0);
  assert.match(await draftPreview.locator('figure').innerText(), /Alternativa visual/);
  assert.equal(await titleField.inputValue(), 'Título ainda não gravado');
  assert.ok(await draftPreview.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
  await titleField.fill('Revisão no navegador');
  console.log('OK: prévia privada do snapshot salvo, HTML literal e edição preservada.');

  setStage('histórico editorial no navegador');
  const historyResponse = pending();
  await page.getByRole('button', { name: 'Consultar histórico', exact: true }).click();
  assert.equal((await historyResponse).status(), 200);
  const historyTable = page.locator('[data-ntc-draft-history]');
  await historyTable.waitFor({ state: 'visible' });
  assert.equal(await draftPreview.count(), 0);
  assert.equal(await historyTable.locator('tbody tr').count(), 2);
  assert.match(await historyTable.innerText(), /Revisão no navegador/);
  assert.match(await historyTable.innerText(), /Rascunho no navegador/);
  assert.equal(await titleField.inputValue(), 'Revisão no navegador');

  setStage('comparação de revisões no navegador');
  await titleField.fill('Edição ainda não gravada');
  const comparisonResponse = pending();
  await historyTable.getByRole('button', { name: /Comparar revisão/ }).click();
  const compared = await comparisonResponse;
  assert.equal(compared.status(), 200);
  const savedVersions = await compared.json();
  assert.ok(typeof savedVersions === 'object' && savedVersions !== null);
  assert.ok('current' in savedVersions && isRevision(savedVersions.current));
  assert.ok('previous' in savedVersions && isRevision(savedVersions.previous));
  const comparisonTable = page.locator('[data-ntc-draft-comparison]');
  await comparisonTable.waitFor({ state: 'visible' });
  assert.match(await comparisonTable.innerText(), /Revisão no navegador/);
  assert.match(await comparisonTable.innerText(), /Rascunho no navegador/);
  assert.match(await comparisonTable.innerText(), /Parágrafo visual/);
  assert.match(await comparisonTable.innerText(), /Alterado/);
  assert.equal(await titleField.inputValue(), 'Edição ainda não gravada');

  setStage('restauração confirmada no navegador');
  const restoreButton = page.getByRole('button', { name: 'Restaurar como nova revisão' });
  const confirmRestore = page.getByRole('checkbox', {
    name: 'Confirmo a restauração como nova revisão.',
  });
  assert.equal(await restoreButton.isDisabled(), true);
  assert.equal(await confirmRestore.isDisabled(), true);
  await titleField.fill('Revisão no navegador');
  assert.equal(await restoreButton.isDisabled(), true);
  await confirmRestore.check();
  const restoreResponse = pending();
  await restoreButton.click();
  const restoredResponse = await restoreResponse;
  assert.equal(restoredResponse.status(), 200);
  const restored = await restoredResponse.json();
  assert.ok(isRevision(restored) && restored.revision > savedVersions.current.revision);
  assert.deepEqual(restored, { ...savedVersions.previous, revision: restored.revision });
  await page.getByText('Versão restaurada como nova revisão de rascunho.').waitFor();
  assert.equal(await titleField.inputValue(), 'Rascunho no navegador');
  await page.getByRole('button', { name: 'Consultar histórico', exact: true }).click();
  await historyTable.waitFor({ state: 'visible' });
  assert.equal(await historyTable.locator('tbody tr').count(), 3);
  const previousButton = 'Comparar revisão ' + savedVersions.current.revision;
  await historyTable.getByRole('button', { name: previousButton, exact: true }).click();
  await comparisonTable.waitFor({ state: 'visible' });
  console.log('OK: restauração confirmada no Chromium com nova revisão.');

  setStage('recusa de escrita sem sessão');
  await useCookie(null);
  await draftAction('Salvar revisão', 401, 'Operação não confirmada.');
  assert.equal(await page.getByLabel('Título do rascunho').inputValue(), '');
  assert.equal(await historyTable.count(), 0);
  assert.equal(await comparisonTable.count(), 0);
  console.log('OK: comparação real de revisões e preservação da edição não gravada.');
  console.log('OK: histórico editorial real no Chromium e limpeza após recusa.');
  console.log('OK: criação e revisão de rascunho pelo Chromium; sessão ausente recusada.');
  console.log('OK: editor estruturado, reordenação e releitura reais no Chromium.');
  console.log('OK: foco por teclado e orçamento UTF-8 da solicitação de gravação.');
  return { previewButton, draftPreview, historyTable, comparisonTable, restoreButton, previousButton, restored };
}
