import { expect, test } from '@playwright/test';

test('rascunhos mantêm os dados fora da URL sem JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  try {
    for (const route of ['/contato/', '/como-solicitar-servicos/']) {
      await page.goto(route);
      const form = page.locator('form');
      await expect(form.getByRole('button', { name: /preparar/i })).toBeDisabled();
      await expect(form.locator('input[name="name"]')).toBeDisabled();
      await expect(form.locator('a[href^="mailto:"]').first()).toBeVisible();
      expect(
        await form.evaluate((node: HTMLFormElement) => [...new FormData(node).keys()]),
      ).toEqual([]);
      await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
      await expect(page).toHaveURL(new URL(route, baseURL).href);
    }
  } finally {
    await page.close();
  }
});

test('categorias fora do catálogo retornam 404', async ({ request }) => {
  expect((await request.get('/category/constructor/')).status()).toBe(404);
});

test('homologação não anuncia sitemap público nem permite indexação', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(await robots.text()).toContain('Disallow: /');
  expect(await robots.text()).not.toContain('Sitemap:');
  expect(robots.headers()['x-robots-tag']).toContain('noindex');
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  expect(await sitemap.text()).not.toContain('<loc>');
  expect(sitemap.headers()['x-robots-tag']).toContain('noindex');
});
