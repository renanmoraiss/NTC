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

test('Home mantém apresentação acadêmica limpa com fotografias locais', async ({ page }) => {
  await page.goto('/');

  const hero = page.locator('main > section').first();
  await expect(hero).toHaveCSS('background-color', 'rgb(245, 248, 249)');
  const mainPhoto = hero.locator('figure img');
  await expect(mainPhoto).toBeVisible();
  await expect(mainPhoto).toHaveAttribute('src', /ntc-laboratory-3133/);

  const labGallery = page.locator('section[class*="labGallery"]');
  await expect(labGallery.locator('a[href^="/"]')).toHaveCount(4);
});

test('cabeçalho acessível acompanha leitura sem esconder conteúdo mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const header = page.locator('body > header');
  await expect(header).toHaveCSS('position', 'sticky');
  await page.evaluate(() => window.scrollTo(0, 800));
  await expect(header).toBeVisible();

  const totalWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(totalWidth).toBeLessThanOrEqual(375);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
