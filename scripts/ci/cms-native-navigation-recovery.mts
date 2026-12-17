import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type VisibilityPage = {
  evaluate(callback: (hidden: boolean) => void, hidden: boolean): Promise<unknown>;
};
type RecoveryResponse = { status(): number; json(): Promise<unknown> };
type RecoveryRequest = {
  post(url: string, options: {
    headers: { Origin: string };
    data: { command: 'get'; slug: string };
  }): Promise<RecoveryResponse>;
};
type FailureRoute = { abort(code: 'failed'): Promise<void> };
type LostWriteRoute = FailureRoute & {
  fetch(options: { maxRedirects: 0; maxRetries: 0 }): Promise<RecoveryResponse>;
};
type RecoveryDraft = Record<string, unknown> & { revision: number; title: string };

function validateRecoveryDraft(body: unknown): RecoveryDraft {
  assert.ok(typeof body === 'object' && body !== null && !Array.isArray(body));
  assert.ok('revision' in body && typeof body.revision === 'number');
  assert.ok(Number.isSafeInteger(body.revision) && body.revision > 0);
  assert.ok('title' in body && typeof body.title === 'string');
  return { ...body, revision: body.revision, title: body.title };
}

export function createEditorialVisibility(page: VisibilityPage) {
  return async function visibility(hidden: boolean): Promise<void> {
    await page.evaluate((hide) => {
      if (hide) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      } else if (!Reflect.deleteProperty(document, 'visibilityState')) {
        throw new Error('Não foi possível restaurar a visibilidade.');
      }
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  };
}

export function createRecoveryReader(request: RecoveryRequest, slug: string) {
  return async function readRecovery(): Promise<RecoveryDraft> {
    const result = await request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: { command: 'get', slug },
    });
    assert.equal(result.status(), 200);
    return validateRecoveryDraft(await result.json());
  };
}

export function dropBeforeWrite(route: FailureRoute): Promise<void> {
  return route.abort('failed');
}

export function createLostWriteProbe() {
  let committed: RecoveryDraft | null = null;
  let writeAttempts = 0;
  async function dropAfter(route: LostWriteRoute): Promise<void> {
    writeAttempts += 1;
    try {
      const result = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      if (result.status() === 200) committed = validateRecoveryDraft(await result.json());
    } finally {
      await route.abort('failed');
    }
  }
  function confirm(before: RecoveryDraft, title: string): RecoveryDraft {
    assert.equal(writeAttempts, 1);
    assert.ok(committed && committed.revision > before.revision);
    assert.equal(committed.title, title);
    return committed;
  }
  return { dropAfter, confirm };
}

type RecoveryLocator = {
  fill(value: string): Promise<void>;
  click(): Promise<void>;
  count(): Promise<number>;
  isDisabled(): Promise<boolean>;
  inputValue(): Promise<string>;
  innerText(): Promise<string>;
  filter(options: { hasText: string }): RecoveryLocator;
  waitFor(options?: { state: 'visible' }): Promise<void>;
};
type WriteHandler = (route: LostWriteRoute) => Promise<void>;
type RecoveryBrowserPage = {
  getByRole(role: 'button', options: { name: string; exact?: true }): RecoveryLocator;
  getByLabel(label: string): RecoveryLocator;
  locator(selector: string): RecoveryLocator;
  route(path: string, handler: WriteHandler): Promise<void>;
  unroute(path: string, handler: WriteHandler): Promise<void>;
};
type SessionPage = RecoveryBrowserPage & {
  getByText(text: string, options: { exact: true }): RecoveryLocator;
  goto(url: string): Promise<unknown>;
  goBack(): Promise<unknown>;
  waitForURL(url: string): Promise<void>;
  waitForResponse(predicate: (response: RecoveryResponse & { url(): string }) => boolean): Promise<RecoveryResponse>;
};

function sessionBinding(value: unknown): string {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value));
  assert.ok('binding' in value && typeof value.binding === 'string' && value.binding.length > 0);
  return value.binding;
}

export function assertDistinctSessionBindings(primary: unknown, secondary: unknown): void {
  assert.notEqual(sessionBinding(primary), sessionBinding(secondary));
}

export async function verifyInterruptedEditorialWrites(
  page: RecoveryBrowserPage,
  beforeFailure: RecoveryDraft,
  ports: {
    readRecovery(): Promise<RecoveryDraft>;
    setStage(stage: string): void;
  },
): Promise<void> {
  const { readRecovery, setStage } = ports;
  const writePath = origin + '/api/ntc/admin/drafts';
  const titleField = page.getByLabel('Título do rascunho');
  const suspendedDraft = page.locator('[data-ntc-draft-suspended]');
  const draftStatus = page.locator('[data-ntc-draft-status]');
  setStage('falha de gravação antes do envio e após commit');
  const localAfterFailure = 'Edição sintética com resposta perdida';
  await titleField.fill(localAfterFailure);
  const dropBefore = dropBeforeWrite;
  await page.route(writePath, dropBefore);
  try {
    await page.getByRole('button', { name: 'Salvar revisão', exact: true }).click();
    await suspendedDraft.filter({ hasText: 'Não foi possível revalidar.' }).waitFor();
    assert.equal(await titleField.count(), 0);
  } finally {
    await page.unroute(writePath, dropBefore);
  }
  assert.deepEqual(await readRecovery(), beforeFailure);
  await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
  await draftStatus.filter({ hasText: 'Sessão revalidada.' }).waitFor();
  assert.equal(await titleField.inputValue(), localAfterFailure);

  let committed: RecoveryDraft;
  const lostWrite = createLostWriteProbe();
  const { dropAfter } = lostWrite;
  await page.route(writePath, dropAfter);
  try {
    await page.getByRole('button', { name: 'Salvar revisão', exact: true }).click();
    await suspendedDraft.filter({ hasText: 'Não foi possível revalidar.' }).waitFor();
    assert.equal(await titleField.count(), 0);
    committed = lostWrite.confirm(beforeFailure, localAfterFailure);
  } finally {
    await page.unroute(writePath, dropAfter);
  }
  assert.deepEqual(await readRecovery(), committed);
  await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
  await page.locator('[data-ntc-local-conflict]').waitFor({ state: 'visible' });
  assert.match(await page.locator('[data-ntc-local-conflict]').innerText(), /Edição sintética com resposta perdida/);
  await page.getByRole('button', { name: 'Aplicar escolhas ao formulário' }).click();
  await draftStatus.filter({ hasText: 'Escolhas aplicadas ao formulário.' }).waitFor();
  assert.equal(await titleField.inputValue(), localAfterFailure);
  assert.deepEqual(await readRecovery(), committed);
  await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
  console.log('OK: gravação não enviada e resposta perdida após commit, sem repetição automática.');
}

export async function verifyEditorialSessionRecovery(
  page: SessionPage,
  input: {
    administrator: string;
    administratorOther: string;
    expiryCookie: string;
    preview: string;
    nativeAdmin: string;
  },
  ports: {
    useCookie(cookie: string): Promise<void>;
    visibility(hidden: boolean): Promise<void>;
    expireEditorialSession(): Promise<unknown>;
    post(url: string, options: { headers: { Origin: string }; data: Record<string, unknown> }): Promise<RecoveryResponse>;
    setStage(stage: string): void;
  },
): Promise<void> {
  const { administrator, administratorOther, expiryCookie, preview, nativeAdmin } = input;
  const { useCookie, visibility, expireEditorialSession, post, setStage } = ports;
  const titleField = page.getByLabel('Título do rascunho');
  const suspendedDraft = page.locator('[data-ntc-draft-suspended]');
  const draftStatus = page.locator('[data-ntc-draft-status]');
  setStage('novo rascunho, rede indisponível e retomada vinculada');
  await useCookie(administrator);
  await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
  await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
  const localTitle = 'Edição privada sintética antes de gravar';
  await titleField.fill(localTitle);
  await page.getByLabel('Identificador estável').fill('managed-unsaved-ci');
  await visibility(true);
  await suspendedDraft.waitFor({ state: 'visible' });
  assert.equal(await titleField.count(), 0);
  const draftsPath = origin + '/api/ntc/admin/drafts';
  const unavailable = dropBeforeWrite;
  await page.route(draftsPath, unavailable);
  try {
    await visibility(false);
    await suspendedDraft.filter({ hasText: 'Não foi possível revalidar.' }).waitFor();
    assert.equal(await titleField.count(), 0);
    assert.equal(await page.getByText(localTitle, { exact: true }).count(), 0);
  } finally {
    await page.unroute(draftsPath, unavailable);
  }
  await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
  await draftStatus.filter({ hasText: 'Novo rascunho preservado.' }).waitFor();
  assert.equal(await titleField.inputValue(), localTitle);
  assert.equal(await page.getByLabel('Identificador estável').inputValue(), 'managed-unsaved-ci');

  setStage('sessão MFA distinta da mesma conta não recupera edição');
  assert.ok(administratorOther && administratorOther !== administrator);
  const check = async () => post(draftsPath, {
    headers: { Origin: origin },
    data: { command: 'session-check' },
  });
  const primary = await check();
  assert.equal(primary.status(), 200);
  await visibility(true);
  await suspendedDraft.waitFor({ state: 'visible' });
  await useCookie(administratorOther);
  const secondary = await check();
  assert.equal(secondary.status(), 200);
  assertDistinctSessionBindings(await primary.json(), await secondary.json());
  const wrongSession = page.waitForResponse((result) => result.url() === draftsPath);
  await visibility(false);
  assert.equal((await wrongSession).status(), 403);
  await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
  assert.equal(await titleField.inputValue(), '');
  assert.equal(await page.getByLabel('Identificador estável').inputValue(), '');

  setStage('logout real descarta novo rascunho oculto');
  await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
  await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
  await titleField.fill('Edição sintética antes do logout');
  await visibility(true);
  await suspendedDraft.waitFor({ state: 'visible' });
  const logout = await post(origin + '/api/users/logout', {
    headers: { Origin: origin },
    data: {},
  });
  assert.equal(logout.status(), 200);
  // Reapresentar o cookie antigo, não apenas remover o cookie do navegador.
  await useCookie(administratorOther);
  const revokedSession = page.waitForResponse((result) => result.url() === draftsPath);
  await visibility(false);
  assert.equal((await revokedSession).status(), 401);
  await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
  assert.equal(await titleField.inputValue(), '');
  await useCookie(administrator);
  assert.equal((await check()).status(), 200);
  console.log('OK: rascunho novo, falha de rede, sessão distinta da mesma conta e logout real.');

  setStage('histórico real não reapresenta edição privada anterior');
  await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
  await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
  await titleField.fill('Edição sintética antes do histórico');
  await page.goto(preview);
  await page.goBack();
  await page.waitForURL(nativeAdmin);
  await page.locator('[data-ntc-native-dashboard]').waitFor({ state: 'visible' });
  assert.equal(await titleField.inputValue(), '');
  assert.equal(await titleField.isDisabled(), true);
  console.log('OK: navegação real e retorno pelo histórico sem recuperar edição local.');

  setStage('expiração real por inatividade durante edição privada');
  assert.ok(expiryCookie && typeof expireEditorialSession === 'function');
  await useCookie(expiryCookie);
  await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
  await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
  await titleField.fill('Edição sintética antes da expiração');
  await visibility(true);
  await suspendedDraft.waitFor({ state: 'visible' });
  await expireEditorialSession();
  const expired = page.waitForResponse((result) => result.url() === draftsPath);
  await visibility(false);
  assert.equal((await expired).status(), 403);
  await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
  assert.equal(await titleField.inputValue(), '');
  assert.equal(await titleField.isDisabled(), true);
  assert.equal((await check()).status(), 401);
  console.log('OK: sessão expirada por inatividade no banco, conteúdo descartado no Chromium.');

}
