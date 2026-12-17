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
