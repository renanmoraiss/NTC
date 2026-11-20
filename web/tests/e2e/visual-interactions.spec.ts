import { expect, test } from '@playwright/test';

test('movimento reduzido mantém a interface legível e sem deslocamentos no hover', async ({
  page,
}) => {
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

test('refinamentos visuais não introduzem rolagem horizontal em telas estreitas', async ({
  page,
}) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of ['/', '/quem-somos/', '/projeto-de-p-e-d/', '/ultimas-noticias/']) {
      await page.goto(route);
      await expect(page.locator('main h1')).toBeVisible();
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth, `Overflow horizontal em ${route}, largura ${width}px`).toBeLessThanOrEqual(
        width,
      );
    }
  }
});
