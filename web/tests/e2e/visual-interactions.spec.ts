import { expect, test } from '@playwright/test';

test('movimento reduzido preserva legibilidade e elimina deslocamentos', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const laboratoryImage = page.locator('main a[href="/analise-termica/"] img').first();
  await expect(laboratoryImage).toBeVisible();
  await laboratoryImage.hover();
  await expect(laboratoryImage).toHaveCSS('transform', 'none');
  await expect(page.locator('main h1')).toBeVisible();

  await page.goto('/projeto-de-p-e-d/');
  await expect(page.locator('.page-heading .container')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('main h1')).toBeVisible();
});

test('refinamentos não introduzem overflow horizontal em telas estreitas', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of ['/', '/quem-somos/', '/projeto-de-p-e-d/', '/ultimas-noticias/']) {
      await page.goto(route);
      await expect(page.locator('main h1')).toBeVisible();
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(width);
    }
  }
});

test('revelação por scroll não reduz a opacidade de textos', async ({ page }) => {
  const targets = [
    { path: '/', selector: '[class*="marketHeading"]' },
    { path: '/quem-somos/', selector: '[class*="coordinationHeading"]' },
    { path: '/analise-termica/', selector: '[class*="methodCard"]' },
  ];

  for (const target of targets) {
    await page.goto(target.path);
    const block = page.locator(target.selector).first();
    await block.scrollIntoViewIfNeeded();
    await expect(block).toHaveCSS('opacity', '1');
  }
});

test('índice editorial da Home navega entre as seções sem sair da aplicação', async ({ page }) => {
  await page.goto('/');

  const chapters = page.getByRole('navigation', { name: 'Seções da página inicial' });
  await expect(chapters.getByRole('link', { name: 'Laboratórios' })).toHaveAttribute(
    'href',
    '#laboratorios',
  );
  await expect(chapters.getByRole('link', { name: 'Notícias' })).toHaveAttribute(
    'href',
    '#titulo-noticias',
  );

  await chapters.getByRole('link', { name: 'Atuação' }).click();
  await expect(page).toHaveURL(/#titulo-mercado$/);
  await expect(page.locator('#titulo-mercado')).toBeVisible();
});

test('cabeçalho permanece acessível e índice se adapta ao celular', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  await expect(page.locator('body > header')).toHaveCSS('position', 'sticky');
  const chapters = page.getByRole('navigation', { name: 'Seções da página inicial' });
  await expect(chapters).toHaveCSS('position', 'static');
  await expect(chapters.getByRole('link', { name: 'Notícias' })).toBeVisible();

  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});
