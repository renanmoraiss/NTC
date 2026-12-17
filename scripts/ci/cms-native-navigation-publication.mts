import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type Response = { status(): number; json(): Promise<unknown> };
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
};
type Page = {
  getByLabel(label: string): Locator;
  getByRole(role: 'button', options: { name: string; exact?: true }): Locator;
  locator(selector: string): Locator;
  waitForResponse(predicate: (result: Response & { url(): string }) => boolean): Promise<Response>;
};
type Ports = {
  useCookie(cookie: string): Promise<void>;
  inspectRights(expected: number): Promise<void>;
  decideRights(name: string, expected: 'authorized'): Promise<void>;
  draftAction(button: string, status: number, message: string): Promise<unknown>;
  post(data: Record<string, unknown>): Promise<Response>;
  setStage(stage: string): void;
};
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function record(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value));
  return value;
}
function integer(value: unknown, minimum = 1): number {
  assert.ok(typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum);
  return value;
}

export async function verifyRecoveredPublication(
  page: Page,
  input: { editor: string; administrator: string; slug: string; heading: unknown; original: unknown },
  ports: Ports,
) {
  const { editor, administrator, slug, heading, original } = input;
  const { useCookie, inspectRights, decideRights, draftAction, post, setStage } = ports;
  const originalRevision = integer(record(original).revision);
  const pending = () => page.waitForResponse((result) => result.url() === origin + '/api/ntc/admin/drafts');
  const draftStatus = page.locator('[data-ntc-draft-status]');
  const button = (name: string) => page.getByRole('button', { name });
  async function clickAndWait(name: string): Promise<Response> {
    const response = pending();
    await button(name).click();
    const result = await response;
    assert.equal(result.status(), 200);
    return result;
  }
  async function confirm(name: string, label: string): Promise<Response> {
    assert.equal(await button(name).isDisabled(), true);
    await page.getByLabel(label).check();
    return clickAndWait(name);
  }

  setStage('recuperação de imagem bloqueada no Chromium');
  await useCookie(editor);
  await page.getByLabel('Identificador estável').fill(slug);
  await clickAndWait('Verificar referências bloqueadas');
  const recoveryPlan = page.locator('[data-ntc-repair-plan]');
  await recoveryPlan.waitFor({ state: 'visible' });
  assert.match(await recoveryPlan.innerText(), /indisponíveis: 2\./);
  const recovered = await confirm('Recuperar como nova revisão', 'Confirmo a remoção das referências indisponíveis.');
  const recoveryResult = record(await recovered.json());
  const revision = integer(recoveryResult.revision);
  assert.ok(revision > originalRevision);
  assert.deepEqual(recoveryResult.body, [heading]);
  assert.equal(recoveryResult.reviewState, 'editing');
  await draftStatus.filter({ hasText: 'Rascunho recuperado.' }).waitFor();
  assert.equal(await recoveryPlan.count(), 0);
  assert.equal(await page.getByLabel('Título do bloco 1').inputValue(), 'Texto preservado');
  await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
  console.log('OK: recuperação de imagem bloqueada no Chromium, texto preservado.');
  // O proprietário editor pode restaurar a disponibilidade, sem outro aprovador.
  await inspectRights(200);
  await decideRights('Restaurar na biblioteca', 'authorized');

  setStage('publicação controlada pelo Chromium');
  const publicationTarget = { id: integer(recoveryResult.id), revision };
  async function submitAndApprove(round: number): Promise<number> {
    const submitted = await post({ command: 'submit', ...publicationTarget, round });
    assert.equal(submitted.status(), 200);
    const submittedRound = integer(record(await submitted.json()).reviewRound);
    await useCookie(administrator);
    const approved = await post({ command: 'decide', ...publicationTarget, round: submittedRound, decision: 'approve' });
    assert.equal(approved.status(), 200);
    return submittedRound;
  }
  const submittedRound = await submitAndApprove(integer(recoveryResult.reviewRound, 0));
  await page.getByLabel('Identificador estável').fill(slug);
  await clickAndWait('Verificar devolução à edição');
  const returnPlan = page.locator('[data-ntc-return-plan]');
  await returnPlan.waitFor({ state: 'visible' });
  await confirm('Devolver para edição', 'Confirmo a devolução da revisão aprovada.');
  await draftStatus.filter({ hasText: 'Aprovação devolvida.' }).waitFor();
  assert.equal(await returnPlan.count(), 0);
  await useCookie(editor);
  await submitAndApprove(submittedRound);
  await page.getByLabel('Identificador estável').fill(slug);
  await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
  await clickAndWait('Verificar publicação controlada');
  const publishPlan = page.locator('[data-ntc-publish-plan]');
  await publishPlan.waitFor({ state: 'visible' });
  const published = await confirm('Publicar revisão aprovada', 'Confirmo a publicação experimental desta revisão.');
  const publishedBody = record(await published.json());
  const publishedRevision = integer(publishedBody.publishedRevision);
  assert.ok(publishedRevision > revision);
  assert.equal(integer(publishedBody.id), publicationTarget.id);
  const publicationReceipt = page.locator('[data-ntc-publication-receipt]');
  await publicationReceipt.waitFor({ state: 'visible' });
  assert.ok((await publicationReceipt.innerText()).includes(slug));
  await useCookie(editor);
  const verifiedReceipt = await clickAndWait('Consultar recibo de publicação');
  assert.deepEqual(await verifiedReceipt.json(), publishedBody);
  await publicationReceipt.waitFor({ state: 'visible' });
  return { publishedBody: { ...publishedBody, id: publicationTarget.id, publishedRevision }, publicationReceipt };
}
