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

test('categorias fora do catálogo retornam 404 ou filtro padrão', async ({ request, page }) => {
  expect((await request.get('/category/constructor/')).status()).toBe(404);
  await page.goto('/acervo-historico/?categoria=constructor');
  await expect(page.locator('#archive-category')).toHaveValue('');
});
