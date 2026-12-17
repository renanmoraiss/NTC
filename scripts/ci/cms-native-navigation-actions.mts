import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type ActionResponse = {
  url(): string;
  status(): number;
  request(): { postData(): string | null };
};
type ActionLocator = {
  click(): Promise<void>;
  getAttribute(name: string): Promise<string | null>;
  filter(options: { hasText: string }): ActionLocator;
  waitFor(options: { state: 'visible' }): Promise<void>;
};
type ActionPage<Response extends ActionResponse> = {
  waitForResponse(predicate: (result: Response) => boolean): Promise<Response>;
  getByRole(role: 'button' | 'status', options?: { name: string; exact?: true }): ActionLocator;
  locator(selector: string): ActionLocator;
};

export function createNativeNavigationActions<Response extends ActionResponse>(
  page: ActionPage<Response>,
) {
  async function refresh(expected: number): Promise<void> {
    const response = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/navigation',
    );
    await page.getByRole('button', { name: 'Atualizar coleções' }).click();
    assert.equal((await response).status(), expected);
    const status = page.getByRole('status');
    const message = expected === 200 ? 'Coleções disponíveis' : 'Acesso indisponível';
    await status.filter({ hasText: message }).waitFor({ state: 'visible' });
  }

  async function readRecords(expected: number): Promise<void> {
    const response = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/content',
    );
    await page.getByRole('button', { name: 'Consultar', exact: true }).click();
    assert.equal((await response).status(), expected);
    const status = page.locator('[data-ntc-content-status]');
    const message = expected === 200 ? 'Registros disponíveis' : 'Consulta indisponível';
    await status.filter({ hasText: message }).waitFor({ state: 'visible' });
  }

  async function draftAction(button: string, expected: number, message: string): Promise<Response> {
    const budget = await page
      .locator('[data-ntc-draft-budget]')
      .getAttribute('data-ntc-draft-budget');
    const response = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: button, exact: true }).click();
    const result = await response;
    assert.equal(result.status(), expected);
    if (button !== 'Abrir rascunho') {
      const body = result.request().postData();
      assert.ok(typeof body === 'string' && budget !== null && /^[0-9]+$/.test(budget));
      assert.equal(Number(budget), Buffer.byteLength(body, 'utf8'));
    }
    await page
      .locator('[data-ntc-draft-status]')
      .filter({ hasText: message })
      .waitFor({ state: 'visible' });
    return result;
  }
  return { refresh, readRecords, draftAction };
}
