import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type RightsResponse = {
  url(): string;
  status(): number;
  json(): Promise<unknown>;
  request(): { postDataJSON(): unknown };
};
type RightsLocator = {
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  check(): Promise<void>;
  isDisabled(): Promise<boolean>;
  count(): Promise<number>;
  innerText(): Promise<string>;
  filter(options: { hasText: string }): RightsLocator;
  waitFor(options?: { state: 'visible' }): Promise<void>;
};
type RightsPage<Response extends RightsResponse> = {
  waitForResponse(predicate: (result: Response) => boolean): Promise<Response>;
  getByRole(role: 'button', options: { name: string; exact?: true }): RightsLocator;
  getByLabel(label: string): RightsLocator;
  locator(selector: string): RightsLocator;
};

export function createNativeMediaRightsActions<Response extends RightsResponse>(
  page: RightsPage<Response>,
  imageId: string | number,
) {
  const rightsPath = origin + '/api/ntc/admin/media/rights';
  const rightsId = page.getByLabel('ID da mídia');
  const rightsRecord = page.locator('[data-ntc-media-rights-record]');
  const rightsStatus = page.locator('[data-ntc-media-rights-status]');

  async function inspectRights(expected: number): Promise<void> {
    await rightsId.fill(String(imageId));
    const response = page.waitForResponse((result) => result.url() === rightsPath);
    await page.getByRole('button', { name: 'Consultar imagem' }).click();
    assert.equal((await response).status(), expected);
    if (expected === 200) await rightsRecord.waitFor({ state: 'visible' });
  }

  async function decideRights(name: string, expected: 'restricted' | 'authorized'): Promise<void> {
    const button = page.getByRole('button', { name, exact: true });
    assert.equal(await button.isDisabled(), true);
    await page.getByLabel('Confirmo a alteração da disponibilidade desta imagem.').check();
    const response = page.waitForResponse((result) => result.url() === rightsPath);
    await button.click();
    const result = await response;
    assert.equal(result.status(), 200);
    const body = await result.json();
    assert.ok(typeof body === 'object' && body !== null && 'rights' in body);
    assert.equal(body.rights, expected);
    await rightsStatus.filter({ hasText: 'Disponibilidade atualizada.' }).waitFor();
  }

  return { rightsRecord, rightsStatus, inspectRights, decideRights };
}

export function createPublicationHistoryQuery<Response extends RightsResponse>(
  page: Pick<RightsPage<Response>, 'waitForResponse'>,
) {
  return async function historyQuery(
    button: Pick<RightsLocator, 'click'>,
    expected: number,
  ): Promise<Response> {
    const pendingHistory = page.waitForResponse((result) => {
      if (result.url() !== origin + '/api/ntc/admin/drafts') return false;
      const body = result.request().postDataJSON();
      return typeof body === 'object' && body !== null &&
        'command' in body && body.command === 'publication-history';
    });
    await button.click();
    const result = await pendingHistory;
    assert.equal(result.status(), expected);
    return result;
  };
}

type MediaProofPage<Response extends RightsResponse> = RightsPage<Response>;
type MediaProofResponse = { status(): number; json(): Promise<unknown> };
type MediaProofPorts = {
  useCookie(cookie: string | null): Promise<void>;
  post(data: Record<string, unknown>): Promise<MediaProofResponse>;
  setStage(stage: string): void;
};

export async function prepareRestrictedMediaRecovery<Response extends RightsResponse>(
  page: MediaProofPage<Response>,
  input: { savedImage: { id: number; sha256: string }; editor: string; author: string; administrator: string },
  ports: MediaProofPorts,
) {
  const { savedImage, editor, author, administrator } = input;
  const { useCookie, post, setStage } = ports;
  setStage('decisão de direitos de mídia pelo Chromium');
  const { rightsRecord, rightsStatus, inspectRights, decideRights } =
    createNativeMediaRightsActions(page, savedImage.id);
  await useCookie(editor);
  await inspectRights(200);
  assert.match(await rightsRecord.innerText(), /Disponível na biblioteca/);
  assert.equal(await page.getByRole('button', { name: 'Retirar da biblioteca' }).count(), 1);
  await useCookie(author);
  await inspectRights(404);
  await rightsStatus.filter({ hasText: 'Alteração de mídia não confirmada.' }).waitFor();
  assert.equal(await rightsRecord.count(), 0);
  await useCookie(administrator);
  await inspectRights(200);
  assert.ok((await rightsRecord.innerText()).includes(savedImage.sha256));
  await useCookie(editor);
  const recoverySlug = 'managed-browser-recovery-ci';
  const recoveryHeading = { blockType: 'heading', text: 'Texto preservado', level: 'h2' };
  const recoveryImage = {
    blockType: 'image',
    media: savedImage.id,
    alt: 'Alternativa',
    caption: '',
  };
  const recoveryDraft = await post({
      command: 'create',
      slug: recoverySlug,
      kind: 'page',
      title: 'Recuperação de imagem',
      summary: '',
      body: [recoveryHeading, recoveryImage],
      categories: [],
  });
  assert.equal(recoveryDraft.status(), 201);
  const recoveryOriginal = await recoveryDraft.json();
  await useCookie(administrator);
  await decideRights('Retirar da biblioteca', 'restricted');
  async function verifyAnonymousRightsCleanup(): Promise<void> {
    await useCookie(null);
    await inspectRights(401);
    await rightsStatus.filter({ hasText: 'Alteração de mídia não confirmada.' }).waitFor();
    assert.equal(await rightsRecord.count(), 0);
    console.log('OK: disponibilidade de mídia no Chromium, retirada e restauração manual.');
  }
  return { recoverySlug, recoveryHeading, recoveryOriginal, inspectRights, decideRights, verifyAnonymousRightsCleanup };
}
