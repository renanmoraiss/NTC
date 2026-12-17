import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';
import { createPublicationHistoryQuery } from './cms-native-navigation-rights.mts';

type Response = {
  url(): string;
  status(): number;
  json(): Promise<unknown>;
  request(): { headers(): Record<string, string>; postDataJSON(): unknown };
};
type Locator = {
  fill(value: string): Promise<void>;
  click(): Promise<void>;
  check(): Promise<void>;
  count(): Promise<number>;
  isDisabled(): Promise<boolean>;
  inputValue(): Promise<string>;
  innerText(): Promise<string>;
  filter(options: { hasText: string }): Locator;
  waitFor(options?: { state: 'visible' }): Promise<void>;
  locator(selector: string): Locator;
  getByRole(role: 'button', options: { name: string | RegExp; exact?: true }): Locator;
  getByText(text: string, options: { exact: true }): Locator;
  first(): Locator;
};
type Page = Pick<Locator, 'locator' | 'getByRole'> & {
  getByLabel(label: string): Locator;
  waitForResponse(predicate: (response: Response) => boolean): Promise<Response>;
};
type Publication = { id: number; publishedRevision: number };
type Session = {
  editor: string;
  administrator: string;
  recoverySlug: string;
  publishedBody: Publication;
};
type RecoveryDraft = Record<string, unknown> & { revision: number; title: string };
type HistoryFixture = (
  id: number,
  revision: number,
  work: (ids: number[], diverge: () => Promise<void>) => Promise<void>,
) => Promise<void>;

export function assertWithdrawnRevision(value: unknown, publishedRevision: number): void {
  assert.ok(typeof value === 'object' && value !== null && 'revision' in value);
  assert.ok(typeof value.revision === 'number' && Number.isSafeInteger(value.revision));
  assert.ok(value.revision > publishedRevision);
}

export async function verifyCurrentPublicationAndWithdrawal(
  page: Page,
  input: Session,
  ports: {
    useCookie(cookie: string | null): Promise<void>;
    draftAction(button: string, status: number, message: string): Promise<unknown>;
    setStage(stage: string): void;
  },
): Promise<void> {
  const { editor, administrator, recoverySlug, publishedBody } = input;
  const { useCookie, draftAction, setStage } = ports;
  const draftStatus = page.locator('[data-ntc-draft-status]');
  setStage('histórico da publicação vigente e vínculo da consulta');
  const publicationHistory = page.locator('[data-ntc-publication-history]');
  const publicationReceipt = page.locator('[data-ntc-publication-receipt]');
  const historyButton = page.getByRole('button', { name: 'Consultar histórico de publicações', exact: true });
  const historyQuery = createPublicationHistoryQuery(page);
  const currentHistory = await historyQuery(historyButton, 200);
  const session = currentHistory.request().headers()['x-ntc-draft-session'];
  assert.ok(typeof session === 'string');
  assert.match(session, /^[a-f0-9]{64}$/);
  assert.deepEqual(await currentHistory.json(), { id: publishedBody.id, docs: [
    { publishedRevision: publishedBody.publishedRevision, classification: 'verified', current: true },
  ], next: null });
  await publicationHistory.waitFor();
  assert.match(await publicationHistory.innerText(), /Verificada/);
  assert.match(await publicationHistory.innerText(), /Vigente/);
  assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Próxima página de publicações' }).isDisabled(), true);
  await useCookie(administrator);
  await historyQuery(page.getByRole('button', { name: 'Primeira página de publicações' }), 403);
  await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
  assert.equal(await publicationHistory.count(), 0);
  await useCookie(editor);
  await page.getByLabel('Identificador estável').fill(recoverySlug);
  const receiptAgain = page.waitForResponse((result) => result.url() === origin + '/api/ntc/admin/drafts');
  await page.getByRole('button', { name: 'Consultar recibo de publicação' }).click();
  assert.equal((await receiptAgain).status(), 200);
  await publicationReceipt.waitFor();
  await useCookie(null);
  const deniedReceipt = page.waitForResponse(
    (result) => result.url() === origin + '/api/ntc/admin/drafts',
  );
  await page.getByRole('button', { name: 'Consultar recibo de publicação' }).click();
  assert.equal((await deniedReceipt).status(), 401);
  await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
  assert.equal(await publicationReceipt.count(), 0);
  console.log('OK: publicação experimental no Chromium, confirmação e recibo privado.');
  setStage('retirada de publicação pelo Chromium');
  await useCookie(administrator);
  await page.getByLabel('Identificador estável').fill(recoverySlug);
  const withdrawalResponse = page.waitForResponse(
    (result) => result.url() === origin + '/api/ntc/admin/drafts',
  );
  await page.getByRole('button', { name: 'Verificar retirada de publicação' }).click();
  assert.equal((await withdrawalResponse).status(), 200);
  const withdrawalPlan = page.locator('[data-ntc-withdraw-plan]');
  await withdrawalPlan.waitFor({ state: 'visible' });
  const withdrawButton = page.getByRole('button', { name: 'Retirar publicação', exact: true });
  assert.equal(await withdrawButton.isDisabled(), true);
  await page.getByLabel('Confirmo a retirada desta publicação.').check();
  const withdrawnResponse = page.waitForResponse(
    (result) => result.url() === origin + '/api/ntc/admin/drafts',
  );
  await withdrawButton.click();
  const withdrawal = await withdrawnResponse;
  assert.equal(withdrawal.status(), 200);
  assertWithdrawnRevision(await withdrawal.json(), publishedBody.publishedRevision);
  await draftStatus.filter({ hasText: 'Publicação retirada.' }).waitFor();
  assert.equal(await withdrawalPlan.count(), 0);
  await useCookie(editor);
  await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
  assert.equal(await page.getByLabel('Título do bloco 1').inputValue(), 'Texto preservado');
  assert.equal(await page.getByRole('button', { name: 'Enviar para revisão' }).count(), 1);
}

export async function verifyHistoricalPublication(
  page: Page,
  input: { publishedBody: Publication; beforeFailure: RecoveryDraft },
  ports: {
    withPublicationHistoryFixture: HistoryFixture;
    readRecovery(): Promise<RecoveryDraft>;
    visibility(hidden: boolean): Promise<void>;
    setStage(stage: string): void;
  },
): Promise<void> {
  const { publishedBody, beforeFailure } = input;
  const { withPublicationHistoryFixture, readRecovery, visibility, setStage } = ports;
  const titleField = page.getByLabel('Título do rascunho');
  const suspendedDraft = page.locator('[data-ntc-draft-suspended]');
  const draftStatus = page.locator('[data-ntc-draft-status]');
  const publicationHistory = page.locator('[data-ntc-publication-history]');
  const historyButton = page.getByRole('button', { name: 'Consultar histórico de publicações', exact: true });
  const historyQuery = createPublicationHistoryQuery(page);
  setStage('paginação real e estados negativos do histórico no Chromium');
  assert.equal(typeof withPublicationHistoryFixture, 'function');
  await titleField.fill('Edição local durante consulta histórica');
  const nextPublicationPage = page.getByRole('button', { name: 'Próxima página de publicações', exact: true });
  const firstPublicationPage = page.getByRole('button', { name: 'Primeira página de publicações', exact: true });
  await withPublicationHistoryFixture(publishedBody.id, publishedBody.publishedRevision, async (ids, diverge) => {
    const first = await historyQuery(historyButton, 200);
    const [cursor, last] = [ids[4], ids[5]];
    assert.ok(cursor !== undefined && last !== undefined);
    const expected = ids.map((publishedRevision) => ({ publishedRevision, classification: 'indeterminate', current: false }));
    assert.deepEqual(await first.json(), { id: publishedBody.id, docs: expected.slice(0, 5), next: cursor });
    await publicationHistory.waitFor();
    const rows = publicationHistory.locator('tbody tr');
    assert.equal(await rows.count(), 5);
    assert.equal(await publicationHistory.getByText('Indeterminada', { exact: true }).count(), 5);
    assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 0);
    assert.equal(await nextPublicationPage.isDisabled(), false);
    const second = await historyQuery(nextPublicationPage, 200);
    assert.deepEqual(second.request().postDataJSON(), { command: 'publication-history', id: publishedBody.id, before: cursor });
    assert.deepEqual(await second.json(), { id: publishedBody.id, docs: [
      { publishedRevision: last, classification: 'indeterminate', current: false }, { publishedRevision: publishedBody.publishedRevision, classification: 'verified', current: false },
    ], next: null });
    await publicationHistory.getByText('Verificada', { exact: true }).waitFor();
    assert.equal(await rows.count(), 2);
    assert.equal(await nextPublicationPage.isDisabled(), true);
    assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 1);
    await diverge();
    await historyQuery(firstPublicationPage, 200);
    await publicationHistory.getByText('Indeterminada', { exact: true }).first().waitFor();
    await historyQuery(nextPublicationPage, 200);
    await publicationHistory.getByText('Inconsistente', { exact: true }).waitFor();
    assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Restaurar como nova revisão' }).count(), 0);
    assert.equal(await titleField.inputValue(), 'Edição local durante consulta histórica');
  });
  assert.deepEqual(await readRecovery(), beforeFailure);
  console.log('OK: duas páginas reais no Chromium, cursor, versões órfãs e divergência sem ação de restauração.');
  setStage('histórico retirado, comparação sem escrita e ocultação');
  await titleField.fill('Edição local durante consulta histórica');
  const historical = await historyQuery(historyButton, 200);
  assert.deepEqual(await historical.json(), { id: publishedBody.id, docs: [
    { publishedRevision: publishedBody.publishedRevision, classification: 'verified', current: false },
  ], next: null });
  await publicationHistory.waitFor();
  assert.match(await publicationHistory.innerText(), /Anterior/);
  assert.equal(await titleField.inputValue(), 'Edição local durante consulta histórica');
  await publicationHistory.getByRole('button', { name: 'Comparar publicação ' + publishedBody.publishedRevision }).click();
  await page.locator('[data-ntc-draft-comparison]').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Restaurar como nova revisão' }).isDisabled(), true);
  assert.deepEqual(await readRecovery(), beforeFailure);
  await historyQuery(historyButton, 200);
  await publicationHistory.waitFor();
  await visibility(true);
  await suspendedDraft.waitFor();
  assert.equal(await publicationHistory.count(), 0);
  await visibility(false);
  await draftStatus.filter({ hasText: 'Sessão revalidada.' }).waitFor();
  assert.equal(await publicationHistory.count(), 0);
  assert.equal(await titleField.inputValue(), 'Edição local durante consulta histórica');
  await titleField.fill(beforeFailure.title);
  console.log('OK: histórico de publicações no Chromium, vínculo, comparação sem escrita e ocultação.');
}
