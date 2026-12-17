import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type AccessLocator = {
  count(): Promise<number>;
  waitFor(options?: { state: 'visible' }): Promise<void>;
  getAttribute(name: string): Promise<string | null>;
};
type AccessPage = {
  goto(url: string): Promise<{ status(): number; headers(): Record<string, string> } | null>;
  waitForURL(url: string): Promise<void>;
  getByRole(role: 'heading', options: { name: string }): AccessLocator;
  locator(selector: string): AccessLocator;
  evaluate(predicate: () => boolean): Promise<boolean>;
  title(): Promise<string>;
};
type AccessInputs = {
  password: string;
  administrator: string;
  editor: string;
  author: string;
  content: {
    own: { id: number | string };
    draft: { id: number | string };
    foreign: { id: number | string };
  };
};
type AccessPorts = {
  useCookie(cookie: string | null): Promise<void>;
  refresh(expected: number): Promise<void>;
  readRecords(expected: number): Promise<void>;
  setStage(stage: string): void;
};

export async function verifyNativeNavigationAccess(
  page: AccessPage,
  { password, administrator, editor, author, content }: AccessInputs,
  { useCookie, refresh, readRecords, setStage }: AccessPorts,
): Promise<void> {
  const preview = origin + '/ntc-admin-preview';
  const nativeAdmin = origin + '/ntc-native-admin';
  const roles: readonly (readonly [string, number])[] = [
    [administrator, 11],
    [editor, 10],
    [author, 10],
  ];

  setStage('shell anônimo');
  const initial = await page.goto(preview);
  assert.ok(initial);
  assert.equal(initial.status(), 200);
  assert.match(initial.headers()['cache-control'] ?? '', /no-store/i);
  await page.getByRole('heading', { name: 'Gestão de conteúdo' }).waitFor();
  const items = page.locator('[data-collection]');
  assert.equal(await items.count(), 0);
  await refresh(401);
  assert.equal(await items.count(), 0);

  setStage('senha sem MFA');
  await useCookie(password);
  await refresh(403);
  assert.equal(await items.count(), 0);

  setStage('três papéis com MFA');
  for (const [cookie, count] of roles) {
    await useCookie(cookie);
    await refresh(200);
    assert.equal(await items.count(), count);
    assert.equal(await page.locator('[data-collection="users"]').count(), count === 11 ? 1 : 0);
    assert.equal(await page.locator('a[href*="/admin/collections"]').count(), 0);
  }

  setStage('layout móvel');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  setStage('recusa limpa metadados anteriores');
  await useCookie(null);
  await refresh(401);
  assert.equal(await items.count(), 0);
  console.log('OK: navegação administrativa real no Chromium, três papéis e recusas.');

  setStage('painel nativo sem sessão');
  await page.goto(nativeAdmin);
  await page.waitForURL(preview);
  assert.equal(await page.locator('[data-ntc-native-dashboard]').count(), 0);
  setStage('painel nativo com senha isolada');
  await useCookie(password);
  await page.goto(nativeAdmin);
  await page.waitForURL(preview);
  assert.equal(await page.locator('[data-ntc-native-dashboard]').count(), 0);

  setStage('painel nativo autenticado');
  for (const [cookie, count] of roles) {
    await useCookie(cookie);
    const response = await page.goto(nativeAdmin);
    assert.equal(response?.status(), 200);
    await page.waitForURL(nativeAdmin);
    await page.locator('[data-ntc-native-dashboard]').waitFor({ state: 'visible' });
    assert.ok((await page.title()).includes('NTC / UNIFEI'));
    assert.equal(await page.locator('html').getAttribute('lang'), 'pt');
    await refresh(200);
    assert.equal(await items.count(), count);
    assert.equal(await page.locator('[data-collection="users"]').count(), count === 11 ? 1 : 0);
    await readRecords(200);
    const records = page.locator('[data-ntc-record]');
    assert.equal(await records.count(), cookie === author ? 2 : 3);
    assert.equal(await page.locator('[data-ntc-record="' + content.own.id + '"]').count(), 1);
    assert.equal(await page.locator('[data-ntc-record="' + content.draft.id + '"]').count(), 1);
    const other = page.locator('[data-ntc-record="' + content.foreign.id + '"]');
    assert.equal(await other.count(), cookie === author ? 0 : 1);
  }
}

export async function verifyOperationalRoutesClosed(
  page: Pick<AccessPage, 'locator'>,
  author: string,
  ports: {
    useCookie(cookie: string | null): Promise<void>;
    readRecords(expected: number): Promise<void>;
    get(url: string, options: { headers: { Origin: string } }): Promise<{ status(): number }>;
    setStage(stage: string): void;
  },
): Promise<void> {
  const { useCookie, readRecords, get, setStage } = ports;
  setStage('revogação limpa registros renderizados');
  await useCookie(null);
  await readRecords(401);
  assert.equal(await page.locator('[data-ntc-record]').count(), 0);
  await useCookie(author);
  setStage('rotas operacionais do painel continuam fechadas');
  for (const path of [
    '/ntc-native-admin/collections/users',
    '/ntc-native-admin/collections/entries',
    '/ntc-native-admin/account',
    '/api/entries',
    '/api/users/me',
    '/api/users',
    '/api/graphql',
  ]) {
    const denied = await get(origin + path, {
      headers: { Origin: origin },
    });
    assert.equal(denied.status(), 404);
  }
}

export async function verifyAnonymousDashboardRedirect(
  page: Pick<AccessPage, 'goto' | 'waitForURL' | 'locator'>,
  ports: { useCookie(cookie: null): Promise<void>; setStage(stage: string): void },
): Promise<void> {
  const { useCookie, setStage } = ports;
  const nativeAdmin = origin + '/ntc-native-admin';
  const preview = origin + '/ntc-admin-preview';
  setStage('painel nativo após remover sessão');
  await useCookie(null);
  await page.goto(nativeAdmin);
  await page.waitForURL(preview);
  assert.equal(await page.locator('[data-ntc-native-dashboard]').count(), 0);
  console.log('OK: dashboard nativo Payload autorizado por MFA, três papéis e recusas.');
}
