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

test('revelação ocorre uma vez e o progresso acompanha o fim da página', async ({ page }) => {
  await page.goto('/');
  const gallery = page.locator('[class*="labGalleryTitle"]');
  await expect(gallery).toHaveAttribute('data-entry', 'waiting');
  await gallery.scrollIntoViewIfNeeded();
  await expect(gallery).toHaveAttribute('data-entry', 'visible');
  await page.keyboard.press('Control+Home');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(gallery).toHaveAttribute('data-entry', 'visible');
  await page.keyboard.press('Control+End');
  await expect
    .poll(() => page.locator('progress').evaluate((bar: HTMLProgressElement) => bar.value))
    .toBeCloseTo(1, 3);
});

test('conteúdo permanece legível sem JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  try {
    await page.goto('/quem-somos/#equipe-atual');
    await expect(page.getByRole('heading', { name: 'Equipe Atual' })).toBeInViewport();
    await expect(page.locator('[data-entry]')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Equipe Atual' })).toHaveCSS('opacity', '1');
  } finally {
    await page.close();
  }
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`logo volta ao topo da Home com preferência de movimento ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/contato/');
    const logo = page.getByRole('link', { name: 'NTC — página inicial' });
    await logo.click();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('link', { name: 'Nossos laboratórios' }).click();
    await expect(page).toHaveURL(/#laboratorios$/);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
    // O foco sem rolagem permite testar o link mesmo com o cabeçalho fora da tela.
    await logo.evaluate((el) => el.focus({ preventScroll: true }));
    const before = await page.evaluate(() => performance.timeOrigin);
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(before);
  });
}
