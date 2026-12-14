import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const origin = 'http://127.0.0.1:3200';

export async function verifyAdminPresentation(cookie) {
  assert.ok(cookie.startsWith('payload-token=') && cookie.length > 'payload-token='.length);
  const browser = await chromium.launch({ headless: true });
  let stage = 'contexto isolado';
  let pageErrors = 0;
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
      locale: 'pt-BR',
    });
    await context.route('**/*', (route) => {
      if (new URL(route.request().url()).origin !== origin) return route.abort();
      return route.continue();
    });
    await context.routeWebSocket('**/*', (socket) => {
      if (new URL(socket.url()).host === '127.0.0.1:3200') socket.connectToServer();
      else socket.close();
    });
    const page = await context.newPage();
    page.on('pageerror', () => {
      pageErrors++;
    });
    page.setDefaultTimeout(30000);
    page.setDefaultNavigationTimeout(120000);

    stage = 'login anônimo';
    const login = await page.goto(origin + '/admin/login');
    assert.equal(login?.status(), 200);
    assert.equal(new URL(page.url()).pathname, '/admin/login');
    assert.match(await page.title(), /NTC \/ UNIFEI/);
    assert.match((await page.locator('html').getAttribute('lang')) ?? '', /^pt(?:-BR)?$/i);
    await page.locator('input[type="password"]').waitFor({ state: 'visible' });

    stage = 'identificação institucional no login';
    const intro = page.locator('[data-ntc-brand="login"]').filter({ visible: true });
    await intro.waitFor({ state: 'visible' });
    assert.match(await intro.textContent(), /NTC \/ UNIFEI/);

    stage = 'logotipo local carregado no login';
    const logo = page.locator('img[src="/ntc-brand/ntc-logo.png"]').filter({ visible: true });
    await logo.waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const image = document.querySelector('img[src="/ntc-brand/ntc-logo.png"]');
      return image?.complete && image.naturalWidth > 0;
    });
    assert.equal(await logo.getAttribute('alt'), 'NTC');
    console.log('OK: login, identificação institucional e logotipo visíveis no Chromium.');

    stage = 'painel autenticado';
    await context.addCookies([
      {
        name: 'payload-token',
        value: cookie.slice('payload-token='.length),
        url: origin,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const dashboard = await page.goto(origin + '/admin');
    assert.equal(dashboard?.status(), 200);
    assert.equal(new URL(page.url()).pathname, '/admin');
    const heading = page.locator('#ntc-admin-intro-heading');
    await heading.waitFor({ state: 'visible' });
    assert.equal(await heading.textContent(), 'Gestão de conteúdo');

    stage = 'marca de navegação e cabeçalho';
    const mark = page.locator('svg[data-ntc-brand="navigation"]').filter({ visible: true }).first();
    await mark.waitFor({ state: 'visible' });
    assert.equal((await mark.locator('text').textContent())?.trim(), 'NTC');
    assert.equal(await page.getByText('Ambiente experimental', { exact: true }).count(), 0);
    console.log('OK: painel autenticado e sigla NTC visíveis no Chromium.');
  } catch {
    // Nunca imprimir HTML, cookies, valores de formulário ou mensagens do navegador.
    throw new Error('Regressão visual administrativa: ' + stage + '; erros JS: ' + pageErrors);
  } finally {
    await browser.close();
  }
}
