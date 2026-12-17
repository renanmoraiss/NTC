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
