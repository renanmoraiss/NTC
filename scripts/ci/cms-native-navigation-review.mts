import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type ReviewLocator = {
  fill(value: string): Promise<void>;
  click(): Promise<void>;
  check(): Promise<void>;
  count(): Promise<number>;
  isDisabled(): Promise<boolean>;
  inputValue(): Promise<string>;
  waitFor(options?: { state: 'visible' }): Promise<void>;
  locator(selector: string): ReviewLocator;
  getByRole(role: 'button', options: { name: string; exact?: true }): ReviewLocator;
};
type ReviewResponse = { url(): string; status(): number; json(): Promise<unknown> };
type ReviewPage = {
  getByLabel(label: string): ReviewLocator;
  getByRole(role: 'button' | 'checkbox', options: { name: string; exact?: true }): ReviewLocator;
  getByText(text: string, options?: { exact: boolean }): ReviewLocator;
  locator(selector: string): ReviewLocator;
  waitForResponse(predicate: (result: ReviewResponse) => boolean): Promise<ReviewResponse>;
};
type ReviewPorts = {
  useCookie(cookie: string | null): Promise<void>;
  draftAction(button: string, expected: number, message: string): Promise<unknown>;
  setStage(stage: string): void;
  checkPublication(): Promise<{ status(): number }>;
};

export async function verifyEditorialReview(
  page: ReviewPage,
  { author, editor, previousButton, restored }: {
    author: string; editor: string; previousButton: string; restored: Record<string, unknown>;
  },
  { useCookie, draftAction, setStage, checkPublication }: ReviewPorts,
): Promise<void> {
  assert.ok(typeof restored.id === 'number' && Number.isSafeInteger(restored.id) && restored.id > 0);
  assert.ok(typeof restored.revision === 'number' && Number.isSafeInteger(restored.revision) && restored.revision > 0);
  const body: unknown = restored.body;
  assert.ok(Array.isArray(body));
  const titleField = page.getByLabel('Título do rascunho');
  const historyTable = page.locator('[data-ntc-draft-history]');
  const comparisonTable = page.locator('[data-ntc-draft-comparison]');
  const restoreButton = page.getByRole('button', { name: 'Restaurar como nova revisão' });
  const libraryButton = page.getByRole('button', { name: 'Consultar imagens autorizadas' });
  const previewButton = page.getByRole('button', { name: 'Visualizar revisão salva' });
  const draftPreview = page.locator('[data-ntc-draft-preview]');
  const pending = () => page.waitForResponse((result) => result.url() === origin + '/api/ntc/admin/drafts');

  setStage('submissão editorial confirmada no navegador');
  await useCookie(author);
  await page.getByLabel('Identificador estável').fill('managed-ui-ci');
  await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
  const submitButton = page.getByRole('button', { name: 'Enviar para revisão' });
  const confirmSubmit = page.getByRole('checkbox', {
    name: 'Confirmo a submissão da revisão salva.',
  });
  await titleField.fill('Edição não gravada');
  assert.equal(await submitButton.isDisabled(), true);
  assert.equal(await confirmSubmit.isDisabled(), true);
  await titleField.fill('Rascunho no navegador');
  assert.equal(await submitButton.isDisabled(), true);
  await confirmSubmit.check();
  const submittedResponse = pending();
  await submitButton.click();
  const submission = await submittedResponse;
  assert.equal(submission.status(), 200);
  const pendingReview = { ...restored, reviewState: 'submitted', reviewRound: 1 };
  assert.deepEqual(await submission.json(), pendingReview);
  await page.getByText('Aguardando revisão editorial.', { exact: true }).waitFor();
  const approveButton = page.getByRole('button', { name: 'Aprovar revisão', exact: true });
  const rejectButton = page.getByRole('button', { name: 'Rejeitar revisão', exact: true });
  assert.equal(await approveButton.count(), 0);
  assert.equal(await rejectButton.count(), 0);
  assert.equal(await libraryButton.count(), 0);
  assert.equal(await titleField.isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Salvar revisão' }).isDisabled(), true);
  await page.getByRole('button', { name: 'Consultar histórico', exact: true }).click();
  await historyTable.waitFor({ state: 'visible' });
  assert.equal(await historyTable.locator('tbody tr').count(), 3);
  await historyTable.getByRole('button', { name: previousButton, exact: true }).click();
  await comparisonTable.waitFor({ state: 'visible' });
  assert.equal(await restoreButton.isDisabled(), true);
  await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
  assert.equal(await comparisonTable.count(), 0);
  console.log('OK: submissão real no Chromium e bloqueio de edição e restauração.');

  setStage('decisão editorial por revisor no navegador');
  await useCookie(editor);
  await page.getByLabel('Identificador estável').fill('managed-ui-ci');
  await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
  assert.equal(await approveButton.isDisabled(), true);
  assert.equal(await rejectButton.isDisabled(), true);
  const confirmDecision = page.getByRole('checkbox', {
    name: 'Confirmo a decisão sobre a revisão submetida.',
  });
  await confirmDecision.check();
  const decisionResponse = pending();
  await approveButton.click();
  const decision = await decisionResponse;
  assert.equal(decision.status(), 200);
  assert.deepEqual(await decision.json(), {
    id: restored.id,
    revision: restored.revision,
    reviewState: 'approved',
    reviewRound: 1,
  });
  await page.getByText('Revisão aprovada. Abra novamente para consultar.').waitFor();
  await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
  await page.getByText('Revisão aprovada. Verifique a publicação controlada.').waitFor();
  // A restauração anterior removeu a imagem adicionada na segunda versão.
  const blocks: unknown[] = body;
  for (const item of blocks) {
    assert.ok(typeof item === 'object' && item !== null && 'blockType' in item);
    assert.notEqual(item.blockType, 'image');
  }
  const restoredPublication = await checkPublication();
  assert.equal(restoredPublication.status(), 200);
  assert.equal(await titleField.isDisabled(), true);
  assert.equal(await approveButton.count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Enviar para revisão' }).count(), 0);
  const approvedPreviewResponse = pending();
  await previewButton.click();
  assert.equal((await approvedPreviewResponse).status(), 200);
  await draftPreview.waitFor({ state: 'visible' });
  await useCookie(null);
  const deniedPreviewResponse = pending();
  await previewButton.click();
  assert.equal((await deniedPreviewResponse).status(), 401);
  await page.getByText('Operação não confirmada.', { exact: false }).waitFor();
  assert.equal(await draftPreview.count(), 0);
  assert.equal(await titleField.inputValue(), '');
  await useCookie(editor);
  await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
  console.log('OK: decisão real no Chromium, autorização e revisão aprovada congelada.');
}
