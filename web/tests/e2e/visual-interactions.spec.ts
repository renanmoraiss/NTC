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

test('barra de progresso acompanha a leitura sem interceptar cliques', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const supported = await page.evaluate(() =>
    CSS.supports('animation-timeline: scroll(root block)'),
  );
  test.skip(!supported, 'Navegador sem suporte nativo à timeline de rolagem.');

  const progress = async () =>
    page.evaluate(() => {
      const style = getComputedStyle(document.body, '::before');
      return {
        value: new DOMMatrixReadOnly(style.transform).a,
        pointerEvents: style.pointerEvents,
        animationName: style.animationName,
      };
    });

  await expect.poll(async () => (await progress()).value).toBeLessThan(0.15);
  expect((await progress()).pointerEvents).toBe('none');
  expect((await progress()).animationName).toBe('ntc-reading-progress');

  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, document.documentElement.scrollHeight);
  });

  await expect.poll(async () => (await progress()).value).toBeGreaterThan(0.85);
});

test('blocos entram durante a rolagem sem perder o contraste do texto', async ({ page }) => {
  await page.goto('/');
  const block = page.locator('a[class*="labGalleryCard"]').first();

  await block.scrollIntoViewIfNeeded();
  await expect(block).toHaveCSS('opacity', '1');

  await expect(block).toHaveAttribute('data-scroll-revealed', 'true');
  await expect(block).toHaveCSS('animation-name', 'none');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(block).toHaveCSS('animation-name', 'none');
  await expect(block).toHaveCSS('transform', 'none');

  const progressBar = await page.evaluate(
    () => getComputedStyle(document.body, '::before').content,
  );
  expect(progressBar).toBe('none');
});

test('a animação de entrada realmente começa quando um card alcança a tela', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const originalAnimate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (this.hasAttribute('data-scroll-reveal')) {
        this.setAttribute('data-reveal-animation-started', 'true');
      }
      return originalAnimate.call(this, keyframes, options);
    };
  });
  await page.goto('/');

  const galleryCard = page.locator('a[class*="labGalleryCard"]').first();
  await expect(galleryCard).not.toHaveAttribute('data-reveal-animation-started', 'true');

  await galleryCard.scrollIntoViewIfNeeded();
  await expect(galleryCard).toHaveAttribute('data-scroll-revealed', 'true');
  await expect(galleryCard).toHaveAttribute('data-reveal-animation-started', 'true');
  await expect(galleryCard).toHaveCSS('opacity', '1');

  await page.evaluate(() => window.scrollTo(0, 0));
  await galleryCard.scrollIntoViewIfNeeded();
  await expect(galleryCard).toHaveAttribute('data-scroll-revealed', 'true');
});

test('conteúdo continua visível com animações reduzidas', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const galleryCard = page.locator('a[class*="labGalleryCard"]').first();
  await galleryCard.scrollIntoViewIfNeeded();
  await expect(galleryCard).toBeVisible();
  await expect(galleryCard).not.toHaveAttribute('data-scroll-revealed', 'true');
  await expect(galleryCard).toHaveCSS('opacity', '1');
});
