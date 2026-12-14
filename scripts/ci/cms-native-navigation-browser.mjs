import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';
import { chromium } from '@playwright/test';
import { isLocalPersistenceAllowed } from './environment.mjs';

const origin = 'http://127.0.0.1:3201';
const preview = origin + '/ntc-admin-preview';
const allowed = /^http:\/\/127\.0\.0\.1:3201(?:\/|$)/;

export async function verifyNativeNavigationBrowser({ password, administrator, editor, author }) {
  const review = process.env.NTC_CMS_NAVIGATION_REVIEW === '1';
  if (
    review &&
    (!isLocalPersistenceAllowed() ||
      process.env.NTC_CMS_NATIVE_NEXT_LOCAL !== '1' ||
      !process.stdin.isTTY ||
      !process.env.DISPLAY)
  ) {
    throw new Error('Avaliação visual permitida somente na fixture local com terminal e display.');
  }
  const browser = await chromium.launch({ headless: !review });
  let stage = 'contexto';
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'block',
      colorScheme: 'dark',
    });
    await context.route(/.*/, (route) => {
      return allowed.test(route.request().url()) ? route.continue() : route.abort();
    });
    await context.routeWebSocket('**/*', (socket) => {
      if (new URL(socket.url()).host === '127.0.0.1:3201') socket.connectToServer();
      else socket.close();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(60000);

    async function useCookie(cookie) {
      await context.clearCookies();
      if (!cookie) return;
      const prefix = 'ntc-native-ci-token=';
      assert.ok(cookie.startsWith(prefix));
      await context.addCookies([
        {
          name: 'ntc-native-ci-token',
          value: cookie.slice(prefix.length),
          url: origin,
          httpOnly: true,
          sameSite: 'Strict',
        },
      ]);
    }

    async function refresh(expected) {
      const response = page.waitForResponse(
        (result) => result.url() === origin + '/api/ntc/admin/navigation',
      );
      await page.getByRole('button', { name: 'Atualizar coleções' }).click();
      assert.equal((await response).status(), expected);
      const status = page.getByRole('status');
      const message = expected === 200 ? 'Coleções disponíveis' : 'Acesso indisponível';
      await status.filter({ hasText: message }).waitFor({ state: 'visible' });
    }

    stage = 'shell anônimo';
    const initial = await page.goto(preview);
    assert.equal(initial?.status(), 200);
    assert.match(initial.headers()['cache-control'] ?? '', /no-store/i);
    await page.getByRole('heading', { name: 'Gestão de conteúdo' }).waitFor();
    const items = page.locator('[data-collection]');
    assert.equal(await items.count(), 0);
    await refresh(401);
    assert.equal(await items.count(), 0);

    stage = 'senha sem MFA';
    await useCookie(password);
    await refresh(403);
    assert.equal(await items.count(), 0);

    stage = 'três papéis com MFA';
    for (const [cookie, count] of [
      [administrator, 11],
      [editor, 10],
      [author, 10],
    ]) {
      await useCookie(cookie);
      await refresh(200);
      assert.equal(await items.count(), count);
      assert.equal(await page.locator('[data-collection="users"]').count(), count === 11 ? 1 : 0);
      assert.equal(await page.locator('a[href*="/admin/collections"]').count(), 0);
    }

    stage = 'layout móvel';
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    stage = 'recusa limpa metadados anteriores';
    await useCookie(null);
    await refresh(401);
    assert.equal(await items.count(), 0);
    console.log('OK: navegação administrativa real no Chromium, três papéis e recusas.');

    if (review) {
      stage = 'avaliação visual local';
      await page.setViewportSize({ width: 1280, height: 900 });
      await useCookie(administrator);
      await page.reload();
      await refresh(200);
      assert.equal(await items.count(), 11);
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        console.log('Interface real aberta no Chromium local com MFA da fixture.');
        await terminal.question('Pressione Enter para concluir a avaliação (limite de 5 min). ', {
          signal: AbortSignal.timeout(300000),
        });
      } catch (error) {
        if (error?.name !== 'AbortError') throw error;
      } finally {
        terminal.close();
      }
    }
  } catch {
    // Não imprimir detalhes do browser, corpo, cookies, traces ou credenciais.
    throw new Error('Falha na navegação administrativa no Chromium: ' + stage);
  } finally {
    await browser.close();
  }
}
