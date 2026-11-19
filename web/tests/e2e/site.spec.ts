import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { load } from 'cheerio';
import { navigationDestinations, navigationGroups } from '../../src/lib/navigation';
import type { LocalContentPage } from '../../src/data/local-content';
import {
  partnerRecords,
  partnerCategoryDescriptions,
  partnerCategoryNames,
  teamRecords,
} from '../../src/lib/records';
import { currentTeam } from '../../src/lib/current-team';

// Páginas e caminhos de navegação pertencem ao novo repositório.
const { pages: localContentPages } = JSON.parse(
  readFileSync(new URL('../../src/data/site-content.json', import.meta.url), 'utf8'),
) as { pages: LocalContentPage[] };

const siteRoutePaths = JSON.parse(
  readFileSync(new URL('../fixtures/route-paths.json', import.meta.url), 'utf8'),
) as string[];

const removedCourseSlugs = [
  '1267',
  'em-breve',
  'em-breve-2',
  'em-breve-3',
  'em-breve-4',
  'em-breve-5',
] as const;

function expectedRoutePath(path: string): string {
  // O caminho reservado para testes redireciona ao início.
  if (path === '/880-2/') return '/';
  // Os anúncios de cursos sem conteúdo são removidos do catálogo e redirecionados.
  if (/^\/(?:1267|em-breve(?:-[2-5])?)\/$/.test(path)) return '/cursos/';
  // Endereços antigos de logos e categorias agora levam somente à página Parceiros.
  if (/^\/dt_logos(?:_category)?\/[^/]+\/$/.test(path)) return '/parceiros/';
  return path;
}

const representativePaths = [
  '/',
  '/contato/',
  '/quem-somos/',
  '/equipamentos/',
  '/publicacoes/',
  '/eventos/',
  '/analise-termica/',
  '/mencao-honrosa-8-congresso-brasileiro-de-carbono-2019/',
];
const externalRequests = new WeakMap<Page, string[]>();

// Aguarda a conclusão da hidratação do menu antes de testar interações React.
async function waitForInteractiveNavigation(page: Page) {
  await expect(page.locator('#primary-navigation')).toHaveAttribute('data-hydrated', 'true');
}

// Todos os recursos devem vir deste servidor; requisições externas são bloqueadas.
test.beforeEach(async ({ page, baseURL }) => {
  const requests: string[] = [];
  externalRequests.set(page, requests);
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL!).origin) {
      requests.push(url.href);
      await route.abort();
      return;
    }
    await route.continue();
  });
});

test.afterEach(async ({ page }) => {
  expect(externalRequests.get(page), 'O site não pode requisitar serviços de outra origem').toEqual(
    [],
  );
});

for (const destination of navigationDestinations.filter(
  (item) => !['/', '/contato/'].includes(item.href),
)) {
  test(`aba ${destination.label} abre o conteúdo sem sair da aplicação`, async ({
    page,
    request,
    baseURL,
  }) => {
    expect(destination.href).toMatch(/^\/(?!\/)/);
    expect((await request.get(destination.href, { maxRedirects: 0 })).status()).toBe(200);
    await page.goto('/');
    await waitForInteractiveNavigation(page);
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    const group = navigationGroups.find((item) =>
      item.sections.some((section) => section.items.some((link) => link.href === destination.href)),
    );
    if (group) {
      const trigger = nav.getByRole('button', { name: group.label, exact: true });
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    } else {
      // Confirma a hidratação React antes de testar a navegação dos links diretos.
      const trigger = nav.getByRole('button', { name: 'Sobre o NTC', exact: true });
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    }
    const link = nav.getByRole('link', { name: destination.label, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', destination.href);
    await link.click();
    await expect(page).toHaveURL(new URL(destination.href, baseURL!).href, { timeout: 15000 });
    if (['/gestao-da-qualidade/', '/como-solicitar-servicos/'].includes(destination.href)) {
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    } else {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(destination.label);
    }
    await expect(nav.locator(`a[href="${destination.href}"]`)).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
}

test('todos os 83 caminhos da aplicação respondem corretamente sem sistemas externos', async ({
  request,
  baseURL,
}) => {
  test.setTimeout(180000);
  expect(siteRoutePaths).toHaveLength(83);
  expect(new Set(siteRoutePaths).size).toBe(siteRoutePaths.length);

  for (const originalPath of siteRoutePaths) {
    const response = await request.get(originalPath);
    const finalUrl = new URL(response.url());
    expect(response.status(), originalPath).toBe(200);
    expect(finalUrl.origin, originalPath).toBe(new URL(baseURL!).origin);
    expect(finalUrl.pathname, originalPath).toBe(expectedRoutePath(originalPath));
    const $ = load(await response.text());
    expect($('main h1').text().trim().length, originalPath).toBeGreaterThan(0);
    const content = $('main').text().replace(/\s+/g, ' ').trim();
    expect(content.length, originalPath).toBeGreaterThan(20);
    expect(content, originalPath).not.toMatch(
      /site anterior|site antigo|site original|versão anterior do site|dados migrados|prévia local/i,
    );
    const oldCmsResources = $(
      'a[href], link[href], script[src], img[src], source[src], iframe[src], form[action]',
    ).filter((_, element) => {
      const item = $(element);
      const target = item.attr('href') ?? item.attr('src') ?? item.attr('action') ?? '';
      return (
        /^(?:https?:)?\/\/(?:www\.)?ntc\.eng\.br(?:\/|$)/i.test(target) ||
        /(?:^|\/)(?:wp-content|wp-includes|wp-json|wp-admin|xmlrpc\.php)(?:\/|$)/i.test(target)
      );
    });
    expect(oldCmsResources.length, originalPath).toBe(0);
    expect($('meta[name="generator"]').attr('content') ?? '', originalPath).not.toMatch(
      /WordPress/i,
    );
  }
});

test('Parceiros mantém fotografia original, Altair menor e logos sem links ou páginas próprias', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/parceiros/');

  const hero = page.getByRole('img', {
    name: 'Instalações do NTC na UNIFEI',
  });
  await expect(hero).toBeVisible();
  await expect(hero).toHaveAttribute('src', /7b653083d6b90f5f764d\.png/);
  await expect
    .poll(() =>
      hero.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
  const heroFrame = page.locator('.page-visual-shell figure');
  const heroHeight = await heroFrame.evaluate((element) => element.getBoundingClientRect().height);
  expect(heroHeight).toBeLessThanOrEqual(270);

  const directory = page.getByRole('region', { name: 'Diretório de organizações' });
  const cards = directory.locator('article[class*="partner"]');
  await expect(cards).toHaveCount(partnerRecords.length);
  await expect(directory.locator('a[href]')).toHaveCount(0);
  await expect(page.locator('main a[href^="/dt_logos"]')).toHaveCount(0);

  for (const category of ['industrias', 'academico', 'instituicoes'] as const) {
    const heading = directory.getByRole('heading', {
      name: partnerCategoryNames[category],
      exact: true,
    });
    await expect(heading).toBeVisible();
    await expect(heading.locator('..')).toContainText(partnerCategoryDescriptions[category]);
  }
  expect(new Set(Object.values(partnerCategoryDescriptions)).size).toBe(3);

  const logos = cards.locator('img');
  await expect(logos).toHaveCount(17);
  const altairLogo = cards.getByRole('img', { name: 'Logomarca de Altair' });
  await expect(altairLogo.locator('..')).toHaveClass(/logoFrameAltair/);
  await expect(altairLogo).toHaveCSS('max-height', '88px');
  await expect(cards.locator('[class*="logoFrameAltair"]')).toHaveCount(1);
  for (const logo of await logos.all()) {
    await expect(logo).toHaveCSS('object-fit', 'contain');
    await expect(logo).toHaveCSS('object-position', '50% 50%');
    await expect
      .poll(() =>
        logo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      )
      .toBe(true);
  }

  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    const layout = await directory.evaluate((element) => ({
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      cards: [...element.querySelectorAll('article[class*="partner"]')].map((card) => {
        const frame = card.querySelector('[class*="logoFrame"]');
        const img = frame?.querySelector('img');
        if (!frame || !img) return -1;
        const a = frame.getBoundingClientRect();
        const b = img.getBoundingClientRect();
        return Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2);
      }),
    }));
    expect(layout.pageWidth, `overflow em ${width}px`).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.cards).toHaveLength(17);
    expect(layout.cards.every((offset) => offset >= 0 && offset <= 2)).toBe(true);
  }

  for (const oldPath of [
    '/dt_logos/embraer/',
    '/dt_logos/unifei/',
    '/dt_logos/altair/',
    '/dt_logos_category/industrias/',
    '/dt_logos_category/academico/',
    '/dt_logos_category/instituicoes/',
  ]) {
    const response = await request.get(oldPath, { maxRedirects: 0 });
    expect(response.status(), oldPath).toBe(308);
    expect(response.headers().location, oldPath).toBe('/parceiros/');
  }
});

test('Notícias reúne os 15 registros por ano e preserva o endereço da página antiga', async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto('/ultimas-noticias/');
  const archive = page.getByRole('region', { name: 'Arquivo de notícias por ano' });
  const cards = archive.getByRole('article');
  await expect(cards).toHaveCount(15);

  const mainLinks = await cards
    .locator('h3 a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(new Set(mainLinks).size).toBe(15);

  const years = archive.getByRole('navigation', { name: 'Navegar por ano de notícias' });
  const yearLinks = years.getByRole('link');
  expect(await yearLinks.count()).toBeGreaterThan(0);
  const href = await yearLinks.first().getAttribute('href');
  expect(href).toMatch(/^#noticias-\d{4}$/);
  await yearLinks.first().click();
  await expect(page).toHaveURL(new URL('/ultimas-noticias/' + href, baseURL!).href);
  await expect(page.locator(href!)).toBeVisible();

  await page.goto('/ultimas-noticias/page/2/');
  const oldPageCards = page.getByRole('main').getByRole('article');
  await expect(oldPageCards).toHaveCount(5);
  const oldLinks = await oldPageCards
    .locator('h3 a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(oldLinks.every((link) => mainLinks.includes(link))).toBe(true);
  await page.getByRole('link', { name: 'Notícias mais recentes' }).click();
  await expect(page).toHaveURL(new URL('/ultimas-noticias/', baseURL!).href);

  for (const path of ['/ultimas-noticias/page/3/', '/eventos/page/2/', '/cursos/page/2/']) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test('Notícias e Eventos permitem consultar os anos sem legenda genérica ou rolagem lateral', async ({
  page,
}) => {
  for (const [slug, kind, label, count] of [
    ['ultimas-noticias', 'noticias', 'notícias', 15],
    ['eventos', 'eventos', 'eventos', 4],
  ] as const) {
    await page.goto('/' + slug + '/');
    const archive = page.getByRole('region', { name: 'Arquivo de ' + label + ' por ano' });
    await expect(archive.getByRole('article')).toHaveCount(count);
    await expect(archive.locator('article img')).toHaveCount(count);
    await expect(archive.locator('article img').first()).toHaveCSS('object-fit', 'contain');
    await expect(archive.locator('figcaption')).toHaveCount(0);
    await expect(archive.getByText('Imagem do acervo do NTC')).toHaveCount(0);

    const years = archive.getByRole('navigation', { name: 'Navegar por ano de ' + label });
    const yearLinks = years.getByRole('link');
    const yearsCount = await yearLinks.count();
    expect(yearsCount).toBeGreaterThan(0);

    for (let index = 0; index < yearsCount; index++) {
      const yearLink = yearLinks.nth(index);
      const year = (await yearLink.locator('span').innerText()).trim();
      const group = archive.locator('#' + kind + '-' + year);
      const records = await group.getByRole('article').count();
      expect(records).toBeGreaterThan(0);
      await expect(yearLink.locator('small')).toHaveText(String(records));
      await expect(group.getByRole('heading', { name: year, exact: true })).toBeVisible();
      for (const date of await group.locator('time[datetime]').all()) {
        await expect(date).toHaveAttribute('datetime', new RegExp('^' + year));
      }
    }

    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }));
      expect(sizes.content, slug + ' em ' + width + 'px').toBeLessThanOrEqual(sizes.viewport + 1);
    }

    await yearLinks.first().click();
    const firstYear = (await yearLinks.first().locator('span').innerText()).trim();
    await expect(page).toHaveURL(new RegExp('/' + slug + '/#' + kind + '-' + firstYear + '

test('busca local por texto e tipo mantém resultados dentro do site', async ({ page, baseURL }) => {
  await page.goto('/busca/');
  const form = page.getByRole('search');
  await form.getByRole('searchbox', { name: 'O que deseja encontrar?' }).fill('analise termica');
  await form.getByRole('combobox', { name: 'Tipo de conteúdo' }).selectOption('page');
  await form.getByRole('button', { name: 'Pesquisar' }).click();
  await expect(page).toHaveURL(/\/busca\/\?q=analise\+termica&tipo=page/);
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Análise Térmica' }),
  ).toHaveAttribute('href', '/analise-termica/');
  // Testa somente a busca e a navegação pelo resultado, sem cliques artificiais no menu.
  await waitForInteractiveNavigation(page);
  const item = page.getByRole('main').getByRole('link', { name: 'Análise Térmica' });
  await item.click();
  await expect(page).toHaveURL(new URL('/analise-termica/', baseURL!).href, { timeout: 15000 });
  await page.goto('/busca/?q=zzzxxyyconteudoinexistente');
  await expect(page.getByText('Nenhum conteúdo encontrado.')).toBeVisible();
});

test('anúncios de cursos sem conteúdo não são publicados', async ({ page, request }) => {
  await page.goto('/acervo-historico/');
  await expect(page.getByRole('main').getByText('Em breve!', { exact: true })).toHaveCount(0);
  await page.goto('/cursos/');
  await expect(page.getByRole('main')).not.toContainText('Em breve!');
  await page.goto('/category/cursos/');
  await expect(page.getByRole('main')).not.toContainText('Em breve!');
  for (const slug of removedCourseSlugs) {
    const response = await request.get(`/${slug}/`, { maxRedirects: 0 });
    expect(response.status(), slug).toBe(308);
    expect(response.headers().location, slug).toBe('/cursos/');
  }
});

test('Cursos apresenta formação institucional sem anunciar turmas não confirmadas', async ({
  page,
}) => {
  await page.goto('/cursos/');
  const section = page.getByRole('region', { name: 'Cursos e capacitação' });
  await expect(
    section.getByRole('heading', { name: 'Formação e capacitação técnica' }),
  ).toBeVisible();
  await expect(section.locator('p')).toHaveCount(2);
  await expect(section).toContainText('capacitação contínua');
  await expect(section).toContainText(
    'docentes, pesquisadores, técnicos, servidores, bolsistas e estudantes',
  );
  await expect(section).not.toContainText(/consulte|em breve|inscrições abertas|próximas turmas/i);
  await expect(section.getByRole('link')).toHaveCount(0);
});

test('acervo histórico filtra por ano e categoria sem apagar publicações', async ({ page }) => {
  await page.goto('/acervo-historico/');
  await expect(page.getByRole('heading', { name: '18 publicações encontradas' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Ano' }).selectOption('2019');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('heading', { name: '1 publicação encontrada' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Ano' }).selectOption('');
  await page.getByRole('combobox', { name: 'Categoria' }).selectOption('eventos');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('heading', { name: '4 publicações encontradas' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(4);
});

test('Projetos e Publicações preservam os conteúdos', async ({ page }) => {
  await page.goto('/projetos/');
  const projects = page.getByRole('region', { name: 'Áreas de aplicação dos projetos do NTC' });
  await expect(projects.getByRole('article')).toHaveCount(6);
  await expect(projects.locator('img')).toHaveCount(6);
  await expect(projects.getByRole('heading', { name: 'Petróleo e Gás' })).toBeVisible();
  await expect(projects.getByRole('heading', { name: 'Aeronáutica', exact: true })).toBeVisible();

  const support = page.getByRole('region', { name: 'Apoio Técnico' });
  await expect(support.locator('img')).toHaveCount(8);
  await expect(support.locator('[data-layout="row"]').nth(1)).toHaveCSS('column-gap', '18px');
  await expect(support.locator('[data-layout="row"]').nth(1)).toHaveCSS('max-width', '1120px');

  await expect(
    page.getByRole('link', { name: /Projeto de modernização e infraestrutura/ }),
  ).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação da página' })).toHaveCount(0);

  await page.goto('/publicacoes/');
  const bibliography = page.getByRole('region', { name: 'Publicações científicas do NTC' });
  await expect(bibliography.getByRole('article')).toHaveCount(44);
  await expect(bibliography).toContainText('Heat Treatment and Lubrication');
});

test('Publicações apresenta 44 referências uniformes, navegação por ano e retorno suave ao topo', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/publicacoes/');

  const bibliography = page.getByRole('region', { name: 'Publicações científicas do NTC' });
  const intro = bibliography.locator('p[class*="sectionLead"]');
  await expect(intro).toContainText('produção científica');
  await expect(intro).not.toContainText(/acervo|histórico|site antigo/i);

  const records = bibliography.getByRole('article');
  await expect(records).toHaveCount(44);
  const sections = bibliography.locator('section[id^="publicacoes-"]');
  await expect(sections).toHaveCount(9);
  const nav = bibliography.getByRole('navigation', { name: 'Navegar por ano de publicação' });
  await expect(nav.getByRole('link')).toHaveCount(9);
  await expect(bibliography).toContainText('44 publicações');

  for (const record of await records.all()) {
    await expect(record.locator('h3')).not.toBeEmpty();
    await expect(record.locator('p[class*="publicationAuthors"]')).not.toBeEmpty();
    await expect(record.locator('p[class*="publicationSource"]')).not.toBeEmpty();
    await expect(record.locator('[class*="publicationNumber"]')).toHaveCount(0);
  }

  await expect(records.first()).toContainText(
    'Heat Treatment and Lubrication Analysis of the Surface Integrity',
  );
  await expect(records.last()).toContainText('Redes neurais artificiais aplicadas');
  await expect(records.getByRole('link')).toHaveCount(0);

  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'smooth');
  await nav.getByRole('link', { name: /2007/ }).click();
  await expect(page).toHaveURL(/#publicacoes-2007$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);

  const beforeTop = await page.evaluate(() => window.scrollY);
  const backToTop = bibliography.getByRole('link', { name: 'Voltar ao topo' });
  await expect(backToTop).toHaveAttribute('href', '#inicio-publicacoes');
  await backToTop.click();
  await expect(page).toHaveURL(/#inicio-publicacoes$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(beforeTop / 4);

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(sizes.document, `overflow em ${width}px`).toBeLessThanOrEqual(sizes.viewport);
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
});

test('Projetos organiza imagens e Apoio Técnico em cards proporcionais no desktop e celular', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/projetos/');

  const intro = page.locator('main p[class*="sectionLead"]');
  await expect(intro).toContainText('pesquisa em materiais compósitos');
  await expect(intro).not.toContainText('acervo histórico');

  const projects = page.getByRole('region', { name: 'Áreas de aplicação dos projetos do NTC' });
  const cards = projects.getByRole('article');
  await expect(cards).toHaveCount(6);
  const projectFrames = cards.locator('figure');
  await expect(projectFrames).toHaveCount(6);

  for (const frame of await projectFrames.all()) {
    await expect(frame).toHaveCSS('height', '174px');
    const img = frame.locator('img');
    await expect(img).toHaveCSS('object-fit', 'contain');
    await expect
      .poll(() =>
        img.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
      )
      .toBe(true);
    const fits = await frame.evaluate((element) => {
      const image = element.querySelector('img');
      if (!image) return false;
      const outer = element.getBoundingClientRect();
      const inner = image.getBoundingClientRect();
      return inner.width <= outer.width && inner.height <= outer.height;
    });
    expect(fits).toBe(true);
  }

  const support = page.getByRole('region', { name: 'Apoio Técnico' });
  const images = support.locator('img');
  await expect(images).toHaveCount(8);
  const supportCards = support.locator(
    '[data-layout="row"]:not(:first-child) > [data-layout="column"]',
  );
  await expect(supportCards).toHaveCount(8);
  for (const image of await images.all()) {
    await expect(image).toHaveCSS('object-fit', 'contain');
    await expect(image).toHaveCSS('object-position', '50% 50%');
  }

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const row = support.locator('[data-layout="row"]').nth(1);
    const cols = await row.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
    );
    expect(cols, `colunas do Apoio Técnico a ${width}px`).toBe(width <= 980 ? 2 : 4);
    const bounds = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(bounds.page, `overflow horizontal a ${width}px`).toBeLessThanOrEqual(bounds.viewport);
  }
});

test('Páginas institucionais não têm overflow mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/projetos/', '/publicacoes/', '/equipamentos/']) {
    await page.goto(path);
    const sizes = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(sizes.content, path).toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('arquivo de autor não atribui indevidamente todas as notícias a uma conta', async ({
  page,
}) => {
  await page.goto('/author/ntc-adm/');
  await expect(page.getByRole('heading', { name: 'Publicações do NTC' })).toBeVisible();
  await expect(page.getByText(/sem atribuição de autoria individual/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Consultar todas as publicações' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(0);
});

test('páginas institucionais não exibem referências a documentos internos', async ({ request }) => {
  for (const path of [
    '/como-solicitar-servicos/',
    '/gestao-da-qualidade/',
    '/modernizacao-2026/',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const $ = load(await response.text());
    const content = $('main').text().replace(/\s+/g, ' ');
    expect(content, path).not.toMatch(/Base informativa:|Referências:\s/);
    expect(content, path).not.toContain('documentação fornecida');
    expect(content, path).not.toContain('relatório de acompanhamento');
    expect(content, path).not.toMatch(
      /NTC–POL–00[12]|Organização da Documentação para Credenciamento/,
    );
    expect($('main h1').text().length, path).toBeGreaterThan(5);
    expect($('main section h2').length, path).toBeGreaterThan(0);
    expect($('main nav[aria-label="Conteúdo relacionado"] a').length, path).toBe(0);
  }
});

test('todas as páginas publicadas respondem localmente com título e conteúdo', async ({
  request,
}) => {
  test.setTimeout(60000);
  expect(localContentPages).toHaveLength(32);
  expect(localContentPages.filter((content) => content.kind === 'page')).toHaveLength(14);
  expect(localContentPages.filter((content) => content.kind === 'post')).toHaveLength(18);
  expect(
    localContentPages.some((content) => removedCourseSlugs.some((slug) => slug === content.slug)),
  ).toBe(false);
  for (const content of localContentPages) {
    const response = await request.get(content.localPath, { maxRedirects: 0 });
    expect(response.status(), content.localPath).toBe(200);
    const $ = load(await response.text());
    expect($('main h1').text(), content.localPath).toBe(content.title);
    expect($('main').text().length, content.localPath).toBeGreaterThan(content.title.length + 20);
    const hasContactForm =
      !['caracterizacao-de-materiais', 'projeto-de-p-e-d'].includes(content.slug) &&
      content.forms.some((form) => form.kind === 'contact');
    expect($('main form').length, content.localPath).toBe(hasContactForm ? 1 : 0);
    expect($('main a[href*="www.ntc.eng.br"]').length, content.localPath).toBe(0);
  }
});

test('links da Home, do rodapé e das notícias mantêm o visitante no novo site', async ({
  page,
  baseURL,
}) => {
  await page.goto('/');
  const homeLinks = await page
    .getByRole('main')
    .locator('a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  expect(homeLinks.length).toBeGreaterThan(10);
  expect(homeLinks.every((href) => href.startsWith('/') || href.startsWith('#'))).toBe(true);
  const footerLinks = await page
    .getByRole('navigation', { name: 'Navegação do rodapé' })
    .locator('a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  expect(footerLinks.every((href) => /^\/(?!\/)/.test(href))).toBe(true);
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Todas as notícias', exact: false })
    .click();
  await expect(page).toHaveURL(new URL('/ultimas-noticias/', baseURL!).href);
  const article = localContentPages.find((content) => content.kind === 'post')!;
  await page.getByRole('main').locator(`a[href="${article.localPath}"]`).first().click();
  await expect(page).toHaveURL(new URL(article.localPath, baseURL!).href);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(article.title);
});

test('submenus exclusivos, clique externo, Escape e foco', async ({ page }) => {
  await page.goto('/');
  await waitForInteractiveNavigation(page);
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const about = nav.getByRole('button', { name: 'Sobre o NTC' });
  const services = nav.getByRole('button', { name: 'Serviços' });
  await about.click();
  await expect(about).toHaveAttribute('aria-expanded', 'true');
  await services.click();
  await expect(about).toHaveAttribute('aria-expanded', 'false');
  await expect(services).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(
    nav.getByRole('link', { name: 'Caracterização de Materiais', exact: false }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(services).toBeFocused();
  await expect(services).toHaveAttribute('aria-expanded', 'false');
  await about.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(about).toHaveAttribute('aria-expanded', 'false');
});

test('menu mobile nativo, submenus, Escape e retorno à Home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const details = page.locator('#mobile-navigation-details');
  const toggle = details.locator(':scope > summary');
  await expect(details).not.toHaveAttribute('open', '');
  await toggle.click();
  await expect(details).toHaveAttribute('open', '');

  const nav = details.getByRole('navigation', { name: 'Navegação principal' });
  const about = nav.locator('details[data-group="about"]');
  const news = nav.locator('details[data-group="news"]');
  await about.locator('summary').click();
  await expect(about).toHaveAttribute('open', '');
  await expect(nav.getByRole('link', { name: 'Quem Somos' })).toBeVisible();

  await news.locator('summary').click();
  await expect(about).not.toHaveAttribute('open', '');
  await expect(news).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(news).not.toHaveAttribute('open', '');
  await expect(news.locator('summary')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(details).not.toHaveAttribute('open', '');
  await expect(toggle).toBeFocused();

  await toggle.click();
  await nav.getByRole('link', { name: 'Contato', exact: true }).click();
  await expect(page).toHaveURL(/\/contato\/$/);
  await expect(page.getByRole('heading', { name: 'Contato', exact: true })).toBeVisible();
  await expect(page.locator('#mobile-navigation-details')).not.toHaveAttribute('open', '');
  await page.getByRole('link', { name: 'NTC — página inicial' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Compósitos');
});

test('menu mobile abre sem JavaScript e permite navegar pela Home', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });

  try {
    const page = await context.newPage();
    await page.goto('/');
    const details = page.locator('#mobile-navigation-details');
    await expect(details).not.toHaveAttribute('open', '');

    await details.locator(':scope > summary').click();
    await expect(details).toHaveAttribute('open', '');
    const nav = details.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav.getByRole('link', { name: 'Home', exact: true })).toBeVisible();

    const about = nav.locator('details[data-group="about"]');
    await about.locator('summary').click();
    await expect(about).toHaveAttribute('open', '');
    const pageLink = nav.getByRole('link', { name: 'Quem Somos', exact: true });
    await expect(pageLink).toBeVisible();
    await pageLink.click();
    await expect(page).toHaveURL(/\/quem-somos\/$/);
    await expect(page.getByRole('heading', { name: 'Quem Somos', exact: true })).toBeVisible();

    await page.setViewportSize({ width: 320, height: 740 });
    const newDetails = page.locator('#mobile-navigation-details');
    await expect(newDetails.locator(':scope > summary')).toBeVisible();
    await newDetails.locator(':scope > summary').click();
    await expect(newDetails).toHaveAttribute('open', '');
    const services = newDetails.locator('details[data-group="services"]');
    await services.locator('summary').click();
    await expect(
      newDetails.getByRole('link', { name: 'Caracterização de Materiais' }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

for (const width of [320, 375, 390, 430, 600, 768, 1024, 1440]) {
  test(`páginas locais sem rolagem horizontal a ${width}px`, async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: 900 });
    for (const path of representativePaths) {
      await page.goto(path);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        path,
      ).toBe(true);
    }
  });
}

for (const path of representativePaths.filter((path) => !['/', '/contato/'].includes(path))) {
  test(`acessibilidade do conteúdo local de ${path}`, async ({ page }) => {
    test.setTimeout(60000);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(path);
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
        `${path} em ${width}px`,
      ).toEqual([]);
    }
  });
}

test('acessibilidade automatizada desktop, mobile e submenu aberto', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const path of ['/', '/contato/']) {
      await page.goto(path);
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
    }
    await waitForInteractiveNavigation(page);
    if (width < 1180) {
      const menu = page.locator('#mobile-navigation-details');
      await menu.locator(':scope > summary').click();
      await menu.locator('details[data-group="about"] > summary').click();
    } else {
      await page.getByRole('button', { name: 'Sobre o NTC' }).click();
    }
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  }
});

test('CSP permite hidratação, bloqueia indexação e troca nonce por resposta', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const response = await page.goto('/');
  expect(response?.headers()['x-robots-tag']).toContain('noindex');
  expect(response?.headers()['x-frame-options']).toBe('DENY');
  expect(response?.headers()['x-content-type-options']).toBe('nosniff');
  expect(response?.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(response?.headers()['permissions-policy']).toContain('camera=()');
  expect(response?.headers()['cache-control']).toContain('no-store');
  const csp = response?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("base-uri 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).toContain("form-action 'self'");
  expect(csp).not.toContain("form-action 'none'");
  expect(csp).not.toContain("'unsafe-eval'");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await waitForInteractiveNavigation(page);
  await page.getByRole('button', { name: 'Serviços' }).click();
  await expect(page.getByRole('button', { name: 'Serviços' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const second = await request.get('/');
  expect(second.headers()['content-security-policy']).not.toBe(csp);
  expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /');
  expect(errors).toEqual([]);
});

test('Gestão da Qualidade apresenta compromissos com leitura proporcional e sem alegar acreditação', async ({
  page,
}) => {
  await page.goto('/gestao-da-qualidade/');
  const main = page.getByRole('main');
  const introduction = main.locator('div[class*="introPanel"]');
  await expect(introduction).toContainText('O NTC adota práticas de gestão');
  await expect(introduction).toContainText('imparcialidade, a ética e a confidencialidade');
  const eyebrow = introduction.locator('span');
  await expect(eyebrow).toHaveText('Compromissos institucionais e imparcialidade');
  const eyebrowSize = await eyebrow.evaluate((element) =>
    parseFloat(getComputedStyle(element).fontSize),
  );
  expect(eyebrowSize).toBeLessThanOrEqual(14);

  const cards = main.locator('div[data-presentation="principles"] > section');
  await expect(cards).toHaveCount(4);
  for (const title of [
    'Política da Qualidade',
    'Imparcialidade',
    'Confidencialidade',
    'Adequação normativa e acreditação',
  ]) {
    await expect(cards.getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  }
  const accreditation = cards.filter({
    has: page.getByRole('heading', { name: 'Adequação normativa e acreditação' }),
  });
  await expect(accreditation).toContainText('ABNT NBR ISO/IEC 17025:2017');
  await expect(accreditation).toContainText('não significa que o processo esteja concluído');

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, 'overflow em ' + width + 'px').toBeLessThanOrEqual(sizes.viewport + 1);
    const titleSize = await cards
      .first()
      .getByRole('heading')
      .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(titleSize).toBeLessThan(24);
  }
});

test('Como Solicitar Serviços exibe triagem simples e quatro etapas responsivas', async ({
  page,
}) => {
  await page.goto('/como-solicitar-servicos/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Conte o que você precisa' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Etapas do atendimento' })).toBeVisible();

  const form = main.locator('form');
  await expect(form).toHaveCount(1);
  await form.getByLabel(/Nome completo/).fill('Pessoa de Teste');
  await form.getByLabel(/E-mail para contato/).fill('contato@example.test');
  await form.getByLabel(/Empresa ou instituição/).fill('Instituição Exemplo');
  await form.getByLabel(/Serviço desejado/).selectOption('Ensaios mecânicos');
  await form
    .getByLabel(/Descreva sua necessidade/)
    .fill('Solicitação de ensaios para amostras de compósito.');
  await expect(form.getByRole('button', { name: 'Preparar e-mail de solicitação' })).toBeVisible();
  await expect(main.getByText(/de acordo com as etapas de atendimento do NTC/)).toHaveCount(0);

  const cards = main.locator('div[data-presentation="steps"] > section:has(> span)');
  await expect(cards).toHaveCount(4);
  for (const title of [
    'Contato e avaliação',
    'Formalização',
    'Execução e resultados',
    'Faturamento e conclusão',
  ]) {
    await expect(cards.getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  }
  await expect(main.getByText(/O NTC emite relatórios de resultados, não laudos/)).toBeVisible();

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, 'overflow em ' + width + 'px').toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('Caracterização de Materiais organiza técnicas sem atendimento e orçamento', async ({
  page,
}) => {
  await page.goto('/caracterizacao-de-materiais/');
  const main = page.getByRole('main');
  const content = main.locator('[data-presentation="material-characterization"]');
  await expect(content).toHaveCount(1);
  await expect(
    content.getByRole('heading', {
      name: 'Técnicas de Caracterização de Materiais Compósitos',
    }),
  ).toBeVisible();

  const cards = content.getByRole('article');
  await expect(cards).toHaveCount(4);
  for (const [heading, count] of [
    ['Análise Físico-Química', 7],
    ['Análise Térmica', 5],
    ['Análise Mecânica', 7],
    ['Qualidade e Especificação', 3],
  ] as const) {
    const card = cards.filter({
      has: page.getByRole('heading', { name: heading, exact: true }),
    });
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('listitem')).toHaveCount(count);
  }

  await expect(
    main.getByRole('heading', { name: /solicite um orçamento|fale com o ntc/i }),
  ).toHaveCount(0);
  await expect(main.locator('form')).toHaveCount(0);
  await expect(content.getByRole('link')).toHaveCount(0);
  await expect(
    content.getByRole('img', {
      name: 'Imagem de compósitos estruturais utilizada na apresentação técnica do NTC',
    }),
  ).toHaveCount(1);

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, `overflow em ${width}px`).toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('P&D apresenta quatro eixos temáticos sem novos projetos e atendimento técnico', async ({
  page,
}) => {
  await page.goto('/projeto-de-p-e-d/');
  const main = page.getByRole('main');
  const content = main.locator('[data-presentation="research-development"]');
  await expect(content).toHaveCount(1);
  await expect(
    content.getByRole('heading', { name: 'Projetos de Inovação Tecnológica' }),
  ).toBeVisible();

  const cards = content.getByRole('article');
  await expect(cards).toHaveCount(4);
  for (const [heading, count] of [
    ['Atividades de P&D', 4],
    ['Aplicação', 4],
    ['Mercado Competitivo', 4],
    ['Resultados', 7],
  ] as const) {
    const card = cards.filter({
      has: page.getByRole('heading', { name: heading, exact: true }),
    });
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('listitem')).toHaveCount(count);
  }

  await expect(main.getByRole('heading', { name: 'Novos Projetos de P&D' })).toHaveCount(0);
  await expect(main.getByRole('heading', { name: 'Fale com o NTC' })).toHaveCount(0);
  await expect(main.locator('form')).toHaveCount(0);
  await expect(content.getByRole('link')).toHaveCount(0);
  await expect(
    content.getByRole('img', {
      name: 'Imagem do acervo institucional relacionada a pesquisa e desenvolvimento no NTC',
    }),
  ).toHaveCount(1);

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, `overflow em ${width}px`).toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('os cinco formulários restantes preservam obrigatoriedade e instruções técnicas', async ({
  page,
}) => {
  test.setTimeout(90000);
  for (const slug of [
    'contato',
    'analise-termica',
    'processamento-e-fabricacao',
    'ensaios-mecanicos',
    'ensaios-nao-destrutivos',
  ]) {
    await page.goto('/' + slug + '/');
    const form = page.getByRole('main').locator('form').first();
    await expect(form.locator('input[name="name"]')).toHaveAttribute('required', '');
    await expect(form.locator('input[name="email"]')).toHaveAttribute('required', '');
    const phone = form.locator('input[name="phone"]');
    const message = form.locator('textarea[name="message"]');
    if (slug === 'ensaios-mecanicos') {
      await expect(phone).toHaveAttribute('required', '');
    } else {
      await expect(phone).not.toHaveAttribute('required');
    }
    if (slug === 'contato') {
      await expect(form.locator('input[name="subject"]')).toBeVisible();
      await expect(message).not.toHaveAttribute('required');
    } else {
      await expect(form.locator('input[name="subject"]')).toHaveCount(0);
      await expect(message).toHaveAttribute('required', '');
    }
    if (['ensaios-mecanicos', 'ensaios-nao-destrutivos'].includes(slug)) {
      await expect(form.locator('input[name="testType"]')).toBeVisible();
      await expect(form.locator('input[name="samples"]')).toBeVisible();
      await expect(form.locator('textarea[name="conditions"]')).toBeVisible();
    } else {
      await expect(form.locator('input[name="testType"]')).toHaveCount(0);
    }
    await expect(form.getByRole('button', { name: 'Preparar e-mail' })).toBeVisible();
    await expect(
      page.getByText('O envio só acontece após sua confirmação no e-mail.', { exact: false }),
    ).toBeVisible();
  }
});

test('validação de telefone impede rascunho inválido para ensaios mecânicos', async ({ page }) => {
  await page.goto('/ensaios-mecanicos/');
  const form = page.getByRole('main').locator('form');
  await form.locator('input[name="name"]').fill('Maria Exemplo');
  await form.locator('input[name="email"]').fill('maria@example.com');
  await form.locator('input[name="phone"]').fill('12345');
  await form.locator('textarea[name="message"]').fill('Solicito orçamento para ensaio de tração.');
  await form.getByRole('button', { name: 'Preparar e-mail' }).click();
  await expect(form.getByRole('alert')).toContainText('telefone válido com DDD');
  await expect(
    page.getByRole('heading', { name: 'Mensagem preparada — ainda não enviada' }),
  ).toHaveCount(0);
});

test('rascunho técnico contém os campos preenchidos e permite copiar sem envio', async ({
  page,
}) => {
  await page.goto('/ensaios-nao-destrutivos/');
  const form = page.getByRole('main').locator('form');
  await form.locator('input[name="name"]').fill('Maria Exemplo');
  await form.locator('input[name="email"]').fill('maria@example.com');
  await form.locator('input[name="phone"]').fill('(35) 99999-9999');
  await form.locator('input[name="testType"]').fill('Ultrassom');
  await form.locator('input[name="samples"]').fill('10 amostras');
  await form.locator('textarea[name="conditions"]').fill('Temperatura ambiente');
  await form.locator('textarea[name="message"]').fill('Gostaria de solicitar um orçamento.');
  await form.getByRole('button', { name: 'Preparar e-mail' }).click();
  await expect(
    page.getByRole('heading', { name: 'Mensagem preparada — ainda não enviada' }),
  ).toBeVisible();
  const href = await page
    .getByRole('link', { name: 'Abrir aplicativo de e-mail' })
    .getAttribute('href');
  expect(href?.startsWith('mailto:ntc@ntc.eng.br?')).toBe(true);
  const parsed = new URL(href!);
  expect(parsed.searchParams.get('subject')).toContain('Ensaios Não Destrutivos');
  expect(parsed.searchParams.get('body')).toContain('Amostras: 10 amostras');
  expect(parsed.searchParams.get('body')).toContain('Tipo de ensaio: Ultrassom');
  expect(parsed.searchParams.get('body')).toContain('Condições particulares: Temperatura ambiente');
  await expect(page.getByLabel('Mensagem para copiar')).toHaveValue(/Maria Exemplo/);
  await expect(page.getByRole('button', { name: 'Copiar mensagem' })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as Window & { copiedDraft?: string }).copiedDraft = value;
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Copiar mensagem' }).click();
  await expect(page.getByRole('status')).toContainText('Mensagem copiada');
  const copied = await page.evaluate(
    () => (window as Window & { copiedDraft?: string }).copiedDraft,
  );
  expect(copied).toContain('Amostras: 10 amostras');
  expect(copied).toContain('Para: ntc@ntc.eng.br');

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('Permissão negada no teste');
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Copiar mensagem' }).click();
  await expect(page.getByRole('status')).toContainText('Não foi possível copiar automaticamente');

  await form.locator('input[name="name"]').fill('Outro nome');
  await expect(
    page.getByRole('heading', { name: 'Mensagem preparada — ainda não enviada' }),
  ).toHaveCount(0);
});

test('contato prepara e-mail local sem depender do serviço anterior', async ({ page }) => {
  await page.goto('/contato/');
  await expect(page.getByRole('heading', { name: 'Fale com o NTC' })).toBeVisible();
  await expect(page.getByRole('main').locator('form')).toHaveCount(1);
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Preparar e-mail' }),
  ).toBeVisible();
  await expect(
    page.getByRole('main').getByText('O envio só acontece após sua confirmação', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('main').locator('a[href*="www.ntc.eng.br"]')).toHaveCount(0);
  await expect(page.locator('a[href*="wa.me"]')).toHaveCount(0);
  const response = await page.goto('/endereco-inexistente/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('não foi encontrada');
});

test('contatos têm ícones e somente o perfil social confirmado está habilitado', async ({
  page,
}) => {
  await page.goto('/');
  for (const region of [page.getByRole('banner'), page.getByRole('contentinfo')]) {
    const phone = region.getByRole('link', { name: '(35) 3629-1948', exact: true });
    await expect(phone).toHaveAttribute('href', 'tel:+553536291948');
    await expect(phone.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    const linkedin = region.getByRole('link', { name: 'LinkedIn do NTC — abre em nova aba' });
    await expect(linkedin).toHaveAttribute(
      'href',
      'https://www.linkedin.com/company/ntc-nucleo-de-tecnologia-em-compositos/',
    );
    await expect(linkedin).toHaveAttribute('target', '_blank');
    await expect(linkedin).toHaveAttribute('rel', /noopener/);
    await expect(linkedin.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    const instagram = region.getByRole('button', { name: 'Instagram — indisponível no momento' });
    await instagram.click();
    await expect(instagram).toHaveAttribute('aria-expanded', 'true');
    await expect(region.getByRole('status')).toHaveText(
      'O canal de Instagram do NTC ainda não tem atendimento confirmado.',
    );
    await page.keyboard.press('Escape');
    await expect(instagram).toHaveAttribute('aria-expanded', 'false');
    await expect(instagram).toBeFocused();
    await instagram.click();
    await page.getByRole('heading', { level: 1 }).click();
    await expect(instagram).toHaveAttribute('aria-expanded', 'false');
  }
  const email = page.getByRole('contentinfo').getByRole('link', { name: 'ntc@ntc.eng.br' });
  await expect(email).toHaveAttribute('href', 'mailto:ntc@ntc.eng.br');
  await expect(email.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.getByRole('banner')).not.toContainText('Universidade Federal de Itajubá');
  await expect(page.locator('a[href*="instagram.com"], a[href*="wa.me"]')).toHaveCount(0);
});

test('WhatsApp permanece circular e fixo no celular, com aviso acessível enquanto não confirmado', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  const button = page.getByRole('button', { name: 'WhatsApp — indisponível no momento' });
  await expect(button).toBeVisible();
  await expect(button.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  const before = await button.boundingBox();
  expect(before?.width).toBe(56);
  expect(before?.height).toBe(56);
  await expect(button).toHaveCSS('border-radius', '50%');
  expect(before!.x + before!.width).toBeLessThanOrEqual(320 - 16);
  expect(before!.y + before!.height).toBeLessThanOrEqual(800 - 16);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const after = await button.boundingBox();
  expect(after?.x).toBe(before?.x);
  expect(after?.y).toBe(before?.y);
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const notice = page.getByRole('status').filter({ hasText: 'O canal de WhatsApp do NTC' });
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText(
    'O canal de WhatsApp do NTC ainda não tem atendimento confirmado.',
  );
  expect((await notice.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await expect(notice).toBeHidden();
  await button.click();
  await page.getByRole('contentinfo').getByText('Itajubá · Minas Gerais', { exact: true }).click();
  await expect(notice).toBeHidden();
  await expect(page.locator('a[href*="wa.me"], a[href*="api.whatsapp.com"]')).toHaveCount(0);
});

test('capturas para revisão visual sem alegar baseline aprovada', async ({ page }) => {
  test.setTimeout(120000);
  await mkdir('../artifacts', { recursive: true });
  for (const [name, width] of [
    ['desktop', 1440],
    ['mobile', 390],
  ] as const) {
    await page.setViewportSize({ width, height: 1000 });
    for (const [slug, path] of [
      ['home', '/'],
      ['quem-somos', '/quem-somos/'],
      ['equipamentos', '/equipamentos/'],
      ['publicacoes', '/publicacoes/'],
    ]) {
      await page.goto(path!);
      for (const img of await page.locator('img').all()) {
        await img.scrollIntoViewIfNeeded();
        await expect
          .poll(
            () =>
              img.evaluate(
                (element: HTMLImageElement) => element.complete && element.naturalWidth > 0,
              ),
            { timeout: 15000 },
          )
          .toBe(true);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `../artifacts/${slug}-${name}.png`, fullPage: true });
    }
  }
});

test('conteúdo institucional não expõe mensagens de migração ao visitante', async ({ request }) => {
  for (const path of [
    '/',
    '/quem-somos/',
    '/equipamentos/',
    '/parceiros/',
    '/publicacoes/',
    '/author/ntc-adm/',
    '/modernizacao-2026/',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const $ = load(await response.text());
    const text = $('main').text().replace(/\s+/g, ' ').trim();
    expect(text, path).not.toMatch(
      /site anterior|site antigo|site original|versão anterior do site|dados migrados|antes de publicação definitiva|prévia local/i,
    );
  }
});

test('coordenação institucional recupera retrato, formação e contatos verificados', async ({
  page,
}) => {
  await page.goto('/quem-somos/');
  const coordination = page.getByRole('region', { name: 'Coordenação do NTC' });
  await expect(coordination).toBeVisible();
  await expect(
    coordination.getByRole('heading', { name: 'Antonio Carlos Ancelotti Junior' }),
  ).toBeVisible();
  const portrait = coordination.getByRole('img', {
    name: 'Retrato institucional do Prof. Dr. Antonio Carlos Ancelotti Junior',
  });
  await expect(portrait).toBeVisible();
  await expect(portrait).toHaveAttribute('src', /antonio-carlos-ancelotti-junior\.webp/);
  await expect(
    coordination.getByText(/Engenheiro Mecânico pela Universidade Federal de Itajubá/),
  ).toBeVisible();
  await expect(
    coordination.getByText(/Doutor em Engenharia Aeronáutica e Mecânica pelo ITA/),
  ).toBeVisible();
  await expect(coordination.getByText(/Embraer \(2001–2011\)/)).toBeVisible();
  await expect(
    coordination.getByRole('link', {
      name: 'Currículo Lattes de Antonio Carlos Ancelotti Junior — abre em nova aba',
    }),
  ).toHaveAttribute('href', 'https://lattes.cnpq.br/1216552811518794');
  await expect(coordination.locator('a[href="mailto:ancelotti@unifei.edu.br"]')).toHaveCount(1);
});

test('links internos rolam suavemente, respeitando movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/quem-somos/');
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'smooth');
  const teamAnchor = page.getByRole('link', { name: 'Conheça a equipe' });
  await expect(teamAnchor).toHaveAttribute('href', '#equipe-atual');
  await teamAnchor.click();
  await expect(page).toHaveURL(/#equipe-atual$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
  await page.goto('/');
  const laboratories = page.getByRole('link', { name: 'Nossos laboratórios' });
  await expect(laboratories).toHaveAttribute('href', '#laboratorios');
  await laboratories.click();
  await expect(page).toHaveURL(/#laboratorios$/);
});

test('perfis usam avatar pequeno com inicial, sem foto genérica', async ({ request, page }) => {
  for (const person of teamRecords) {
    const response = await request.get(`/dt_team/${person.slug}/`);
    expect(response.status(), person.slug).toBe(200);
    const $ = load(await response.text());
    const profile = $('article[class*="profileDetail"]');
    expect(profile.length, person.slug).toBe(1);
    if (person.slug === 'diego-morais-junqueira') {
      const image = profile.find('img');
      expect(image.length, person.slug).toBe(1);
      expect(image.attr('alt')).toBe('Foto de Diego Morais Junqueira');
      expect(image.attr('src')).toContain('diego-morais-junqueira.webp');
      expect(profile.find('[role="img"]').length).toBe(0);
    } else {
      expect(profile.find('img').length, person.slug).toBe(0);
      const avatar = profile.find('[role="img"]');
      expect(avatar.length, person.slug).toBe(1);
      expect(avatar.text().trim(), person.slug).toBe(
        person.name.trim().charAt(0).toLocaleUpperCase('pt-BR'),
      );
      expect(avatar.attr('aria-label'), person.slug).toContain(person.name);
    }
    expect(profile.find('h2').text(), person.slug).toContain('Apresentação');
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/dt_team/rubens-augusto-carvalho-rafanhim/');
  const avatar = page.getByRole('img', {
    name: 'Avatar com a inicial do nome de Rubens Augusto Carvalho Rafanhim',
  });
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveCSS('border-radius', '50%');
  const small = await avatar.boundingBox();
  expect(small).not.toBeNull();
  expect(small?.width).toBeLessThanOrEqual(52);
  expect(small?.height).toBeLessThanOrEqual(52);
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(mobileOverflow).toBe(false);

  await page.setViewportSize({ width: 1280, height: 800 });
  const desktop = await avatar.boundingBox();
  expect(desktop?.width).toBeLessThanOrEqual(64);
  expect(desktop?.height).toBeLessThanOrEqual(64);
});

test('fotos, ordem e perfis individuais da equipe atual estão consistentes', async ({
  page,
  request,
}) => {
  await page.goto('/quem-somos/');
  const current = page.getByRole('region', { name: 'Equipe atual' });
  const names = await current.locator('article h3').allTextContents();
  expect(names).toEqual(currentTeam.map((member) => member.name));

  for (const member of currentTeam) {
    const card = current.locator('article').filter({ hasText: member.name });
    const cardPhoto = card.getByRole('img', { name: `Foto de ${member.name}` });
    await expect(cardPhoto).toBeVisible();
    await expect(cardPhoto).toHaveAttribute('src', new RegExp(`${member.slug}\\.webp`));
    await expect(cardPhoto).toHaveCSS('object-fit', 'cover');
    await expect(cardPhoto).not.toHaveCSS('transform', 'none');
    await expect(cardPhoto.locator('..')).toHaveCSS('overflow', 'hidden');
    await expect(card.getByRole('link', { name: 'Ver perfil' })).toHaveAttribute(
      'href',
      `/equipe/${member.slug}/`,
    );

    const imageResponse = await request.get(member.photo);
    expect(imageResponse.status(), member.slug).toBe(200);
    expect(imageResponse.headers()['content-type'], member.slug).toContain('image/webp');

    const response = await request.get(`/equipe/${member.slug}/`);
    expect(response.status(), member.slug).toBe(200);
    const $ = load(await response.text());
    expect($('main h1').text().trim(), member.slug).toBe(member.name);
    const portrait = $('article[class*="profileCard"] img');
    expect(portrait.length, member.slug).toBe(1);
    expect(portrait.attr('alt'), member.slug).toBe(`Foto de ${member.name}`);
    expect(portrait.attr('src'), member.slug).toContain(`${member.slug}.webp`);
    expect($(`a[href="mailto:${member.email}"]`).length, member.slug).toBeGreaterThan(0);
    if (member.lattes) {
      expect($(`a[href="${member.lattes}"]`).length, member.slug).toBeGreaterThan(0);
    } else {
      const lattesLinks = $('article[class*="profileCard"] a[aria-label^="Currículo Lattes de"]');
      expect(lattesLinks.length).toBe(0);
    }
    if (member.linkedin) {
      expect($(`a[href="${member.linkedin}"]`).length, member.slug).toBeGreaterThan(0);
    }
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/equipe/felipe-eduardo-ribeiro-silva/');
  const portrait = page.getByRole('img', { name: 'Foto de Felipe Eduardo Ribeiro Silva' });
  await expect(portrait).toBeVisible();
  await expect
    .poll(() => portrait.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('cartões de integrantes anteriores usam apresentação direta e link ao final', async ({
  page,
}) => {
  await page.goto('/quem-somos/');
  const former = page.getByRole('region', { name: 'Membros anteriores' });
  const summaries = former.locator('small[class*="formerBiography"]');
  await expect(summaries).toHaveCount(9);
  for (const summary of await summaries.allTextContents()) {
    expect(summary.length).toBeLessThan(220);
    expect(summary).not.toMatch(
      /(?:o perfil|a apresenta[cç][aã]o|a publica[cç][aã]o|as not[ií]cias|o curr[ií]culo|o arquivo) (?:registra|descreve|apresenta|destaca)/i,
    );
  }

  const rubens = former.locator('a[href="/dt_team/rubens-augusto-carvalho-rafanhim/"]');
  await expect(rubens).toContainText('Iniciação científica no NTC');
  await expect(rubens.locator('[class*="profileAction"]')).toHaveText(/Ver perfil/);
  const positions = await rubens.evaluate((card) => {
    const content = card.querySelector('[class*="formerContent"]');
    const action = card.querySelector('[class*="profileAction"]');
    const biography = card.querySelector('[class*="formerBiography"]');
    if (!content || !action || !biography) return null;
    return {
      layout: getComputedStyle(content).display,
      bottom: card.getBoundingClientRect().bottom - action.getBoundingClientRect().bottom,
      paddingTop: Number.parseFloat(getComputedStyle(action).paddingTop),
      gap: action.getBoundingClientRect().top - biography.getBoundingClientRect().bottom,
    };
  });
  expect(positions).not.toBeNull();
  expect(positions?.layout).toBe('flex');
  expect(positions?.bottom).toBeGreaterThanOrEqual(8);
  expect(positions?.paddingTop).toBeGreaterThanOrEqual(12);
  expect(positions?.gap).toBeGreaterThanOrEqual(0);
});

test('equipe atual e membros anteriores permanecem separados e com contatos acessíveis', async ({
  page,
}) => {
  await page.goto('/quem-somos/');
  const current = page.getByRole('region', { name: 'Equipe atual' });
  const former = page.getByRole('region', { name: 'Membros anteriores' });

  await expect(current).toBeVisible();
  await expect(former).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Equipe Atual', exact: true })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Membros Anteriores', exact: true })).toHaveCount(
    1,
  );
  await expect(page.getByRole('heading', { name: /Nossa Equipe/i })).toHaveCount(0);
  await expect(page.getByText('Undergraduate', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Faça parte do NTC' })).toHaveCount(0);
  await expect(current.locator('article')).toHaveCount(11);
  await expect(current.locator('a[href^="mailto:"]')).toHaveCount(11);
  await expect(current.getByRole('link', { name: /^LinkedIn de / })).toHaveCount(8);
  await expect(current.getByRole('link', { name: /^Currículo Lattes de / })).toHaveCount(10);
  await expect(former.locator('a[href^="/dt_team/"]')).toHaveCount(13);
  await expect(former.locator('a[href^="/dt_team/"], article')).toHaveCount(26);
  for (const [label, count] of [
    ['Graduação', 9],
    ['Mestrado', 3],
    ['Doutorado', 10],
    ['Pós-doutorado', 3],
    ['Outros integrantes', 1],
  ] as const) {
    const group = former.getByRole('group', { name: label, exact: true });
    await expect(group).toBeVisible();
    await expect(group.locator(':scope > a, :scope > article')).toHaveCount(count);
  }

  await expect(current).toContainText('Diego Morais Junqueira');
  await expect(former).not.toContainText('Diego Morais Junqueira');
  await expect(current.locator('a[href^="/equipe/"]')).toHaveCount(11);
  await expect(current.locator('img[alt^="Foto de "]')).toHaveCount(11);
  await expect(current.locator('a[href="/equipe/diego-morais-junqueira/"]')).toHaveCount(1);

  const linkedin = current.getByRole('link', {
    name: 'LinkedIn de Gustavo Henrique Maia dos Santos — abre em nova aba',
  });
  await expect(linkedin).toHaveAttribute('href', 'https://www.linkedin.com/in/gustavomaiaemt/');
  await expect(linkedin).toHaveAttribute('target', '_blank');
  await expect(linkedin).toHaveAttribute('rel', /noopener noreferrer/);

  const lattes = current.getByRole('link', {
    name: 'Currículo Lattes de Diego Morais Junqueira — abre em nova aba',
  });
  await expect(lattes).toHaveAttribute('href', 'https://lattes.cnpq.br/7336322947145042');
  await expect(lattes).toHaveAttribute('rel', /noopener noreferrer/);
  await expect(
    current.getByRole('link', { name: 'LinkedIn de Diego Morais Junqueira' }),
  ).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 800 });
  const widths = await current
    .locator('article')
    .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().width));
  expect(widths).toHaveLength(11);
  expect(widths.every((width) => width > 0 && width <= 320)).toBe(true);

  await page.goto('/dt_team/diego-morais-junqueira/');
  await expect(page.getByRole('heading', { name: 'Diego Morais Junqueira' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'equipe atual' })).toHaveAttribute(
    'href',
    '/quem-somos/#equipe-atual',
  );
});

test('todas as notícias históricas exibem artigo limpo, sem comentários ou autoria legada', async ({
  request,
  page,
}) => {
  test.setTimeout(120000);
  const removed = new Set<string>(removedCourseSlugs);
  const posts = localContentPages.filter((item) => item.kind === 'post' && !removed.has(item.slug));
  expect(posts).toHaveLength(18);

  for (const post of posts) {
    const response = await request.get(post.localPath);
    expect(response.status(), post.slug).toBe(200);
    const $ = load(await response.text());
    const main = $('main');
    const article = main.find('article[class*="postArticle"]');
    expect(main.find('h1').first().text().trim(), post.slug).toBe(post.title);
    expect(article.length, post.slug).toBe(1);
    expect(article.find('figure img').first().attr('src'), post.slug).toBeTruthy();
    expect(article.find('figure[class*="postFigure"] figcaption').length, post.slug).toBe(0);
    expect(article.text().trim().length, post.slug).toBeGreaterThan(50);
    expect(main.find('header time').length, post.slug).toBe(1);
    expect(main.text(), post.slug).not.toMatch(
      /Deixe um comentário|Cancelar resposta|Categories:|Category:|Autor:|Related Posts|Navegação de post:/,
    );
    expect(main.find('nav[aria-label="Navegação da página"]').length, post.slug).toBe(0);
  }

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/defesa-de-mestrado-realizada-com-sucesso/');
  await expect(
    page.getByRole('heading', { name: 'Defesa de Mestrado realizada com Sucesso!' }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: /Imagem de arquivo relacionada à publicação/ }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);
});

test('páginas internas não exibem barras de atalhos redundantes no encerramento', async ({
  request,
}) => {
  const paths = [
    '/',
    '/quem-somos/',
    '/projetos/',
    '/publicacoes/',
    '/contato/',
    '/acervo-historico/',
    '/author/ntc-adm/',
    '/2018/02/16/',
    '/como-solicitar-servicos/',
    '/gestao-da-qualidade/',
    '/modernizacao-2026/',
  ];
  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const $ = load(await response.text());
    expect($('main nav[aria-label="Navegação da página"]').length, path).toBe(0);
    expect($('main nav[aria-label="Conteúdo relacionado"]').length, path).toBe(0);
    expect(
      $('main a').filter((_, a) => $(a).text().trim() === 'Entre em contato →').length,
      path,
    ).toBe(0);
  }
});

test('cards de notícias têm resumo legível, imagem inteira e nenhuma legenda genérica', async ({
  page,
}) => {
  await page.goto('/ultimas-noticias/');
  const cards = page.locator('article[class*="newsCard"]');
  await expect(cards).toHaveCount(15);
  const target = cards.filter({
    hasText: 'O Coordenador do NTC apresenta trabalho em Congresso nos EUA',
  });
  await expect(target).toHaveCount(1);
  await expect(target.locator('figcaption')).toHaveCount(0);
  await expect(target.locator('p[class*="newsCardExcerpt"]')).not.toBeEmpty();
  const img = target.locator('img');
  await expect(img).toHaveCSS('object-fit', 'contain');
  await expect
    .poll(() =>
      img.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
    )
    .toBe(true);
});

test('páginas técnicas, institucionais e editoriais usam modelos adequados', async ({ page }) => {
  await page.goto('/ensaios-mecanicos/');
  await expect(page.locator('article[class*="technicalContent"]')).toHaveCount(1);
  await page.goto('/como-solicitar-servicos/');
  await expect(
    page.locator('div[data-presentation="steps"] > section:has(> span[aria-hidden="true"])'),
  ).toHaveCount(4);
  await page.goto('/gestao-da-qualidade/');
  await expect(page.locator('[data-presentation="principles"] > section')).toHaveCount(4);
  await page.goto('/modernizacao-2026/');
  await expect(page.locator('[data-presentation="programme"] > section')).toHaveCount(4);
  await page.goto('/publicacoes/');
  await expect(
    page.getByRole('region', { name: 'Publicações científicas do NTC' }).getByRole('article'),
  ).toHaveCount(44);
});

test('modelos representativos mantêm leitura móvel sem rolagem horizontal', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 320, height: 800 });
  for (const path of [
    '/ultimas-noticias/',
    '/defesa-de-mestrado-realizada-com-sucesso/',
    '/ensaios-mecanicos/',
    '/parceiros/',
    '/projetos/',
    '/como-solicitar-servicos/',
    '/acervo-historico/',
    '/busca/',
    '/contato/',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const widths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(widths.content, path).toBeLessThanOrEqual(widths.viewport + 1);
  }
});

test('capa original do congresso exibe enquadramento completo nas notícias', async ({ page }) => {
  const original = /4fbc3779a94f6120d238\.png/;
  await page.goto('/ultimas-noticias/');
  const card = page
    .locator('article[class*="newsCard"]')
    .filter({ hasText: 'O Coordenador do NTC apresenta trabalho em Congresso nos EUA' });
  const image = card.locator('img');
  await expect(image).toHaveAttribute('src', original);
  await expect(image).toHaveCSS('object-fit', 'contain');

  await card
    .getByRole('link', {
      name: 'O Coordenador do NTC apresenta trabalho em Congresso nos EUA',
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua/);
  const articleImage = page.locator('article[class*="postArticle"] img').first();
  await expect(articleImage).toHaveAttribute('src', original);
  await expect(articleImage).toHaveCSS('object-fit', 'contain');
});

test('cabeçalhos e fotos principais têm respiro visual sem voltar à Home', async ({ page }) => {
  for (const path of [
    '/publicacoes/',
    '/equipamentos/',
    '/contato/',
    '/como-solicitar-servicos/',
    '/gestao-da-qualidade/',
  ]) {
    await page.goto(path);
    const heading = page.locator('.page-heading');
    const visual = page.locator('.page-visual-shell');
    await expect(heading).toBeVisible();
    await expect(visual).toBeVisible();
    await expect(heading.getByRole('link', { name: /^(?:← )?(?:Home|Início)$/i })).toHaveCount(0);
    const gap = await visual.evaluate((node) => {
      const previous = node.previousElementSibling;
      return previous
        ? node.getBoundingClientRect().top - previous.getBoundingClientRect().bottom
        : 0;
    });
    expect(gap, path).toBeGreaterThanOrEqual(24);
  }
});

test('menu utiliza ícone de pesquisa acessível, sem o texto antigo Busca', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const search = nav.getByRole('link', { name: 'Pesquisar no site' });
  await expect(search).toHaveAttribute('href', '/busca/');
  await expect(search.locator('svg')).toHaveCount(1);
  await expect(search).not.toHaveText('Busca');
  await search.click();
  await expect(page).toHaveURL(/\/busca\/$/);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.locator('#mobile-navigation-details > summary').click();
  const mobileSearch = page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Pesquisar no site' });
  await expect(mobileSearch).toBeVisible();
  await mobileSearch.click();
  await expect(page).toHaveURL(/\/busca\/$/);
});
));
  }
});

test('busca local por texto e tipo mantém resultados dentro do site', async ({ page, baseURL }) => {
  await page.goto('/busca/');
  const form = page.getByRole('search');
  await form.getByRole('searchbox', { name: 'O que deseja encontrar?' }).fill('analise termica');
  await form.getByRole('combobox', { name: 'Tipo de conteúdo' }).selectOption('page');
  await form.getByRole('button', { name: 'Pesquisar' }).click();
  await expect(page).toHaveURL(/\/busca\/\?q=analise\+termica&tipo=page/);
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Análise Térmica' }),
  ).toHaveAttribute('href', '/analise-termica/');
  // Testa somente a busca e a navegação pelo resultado, sem cliques artificiais no menu.
  await waitForInteractiveNavigation(page);
  const item = page.getByRole('main').getByRole('link', { name: 'Análise Térmica' });
  await item.click();
  await expect(page).toHaveURL(new URL('/analise-termica/', baseURL!).href, { timeout: 15000 });
  await page.goto('/busca/?q=zzzxxyyconteudoinexistente');
  await expect(page.getByText('Nenhum conteúdo encontrado.')).toBeVisible();
});

test('anúncios de cursos sem conteúdo não são publicados', async ({ page, request }) => {
  await page.goto('/acervo-historico/');
  await expect(page.getByRole('main').getByText('Em breve!', { exact: true })).toHaveCount(0);
  await page.goto('/cursos/');
  await expect(page.getByRole('main')).not.toContainText('Em breve!');
  await page.goto('/category/cursos/');
  await expect(page.getByRole('main')).not.toContainText('Em breve!');
  for (const slug of removedCourseSlugs) {
    const response = await request.get(`/${slug}/`, { maxRedirects: 0 });
    expect(response.status(), slug).toBe(308);
    expect(response.headers().location, slug).toBe('/cursos/');
  }
});

test('Cursos apresenta formação institucional sem anunciar turmas não confirmadas', async ({
  page,
}) => {
  await page.goto('/cursos/');
  const section = page.getByRole('region', { name: 'Cursos e capacitação' });
  await expect(
    section.getByRole('heading', { name: 'Formação e capacitação técnica' }),
  ).toBeVisible();
  await expect(section.locator('p')).toHaveCount(2);
  await expect(section).toContainText('capacitação contínua');
  await expect(section).toContainText(
    'docentes, pesquisadores, técnicos, servidores, bolsistas e estudantes',
  );
  await expect(section).not.toContainText(/consulte|em breve|inscrições abertas|próximas turmas/i);
  await expect(section.getByRole('link')).toHaveCount(0);
});

test('acervo histórico filtra por ano e categoria sem apagar publicações', async ({ page }) => {
  await page.goto('/acervo-historico/');
  await expect(page.getByRole('heading', { name: '18 publicações encontradas' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Ano' }).selectOption('2019');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('heading', { name: '1 publicação encontrada' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Ano' }).selectOption('');
  await page.getByRole('combobox', { name: 'Categoria' }).selectOption('eventos');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('heading', { name: '4 publicações encontradas' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(4);
});

test('Projetos e Publicações preservam os conteúdos', async ({ page }) => {
  await page.goto('/projetos/');
  const projects = page.getByRole('region', { name: 'Áreas de aplicação dos projetos do NTC' });
  await expect(projects.getByRole('article')).toHaveCount(6);
  await expect(projects.locator('img')).toHaveCount(6);
  await expect(projects.getByRole('heading', { name: 'Petróleo e Gás' })).toBeVisible();
  await expect(projects.getByRole('heading', { name: 'Aeronáutica', exact: true })).toBeVisible();

  const support = page.getByRole('region', { name: 'Apoio Técnico' });
  await expect(support.locator('img')).toHaveCount(8);
  await expect(support.locator('[data-layout="row"]').nth(1)).toHaveCSS('column-gap', '18px');
  await expect(support.locator('[data-layout="row"]').nth(1)).toHaveCSS('max-width', '1120px');

  await expect(
    page.getByRole('link', { name: /Projeto de modernização e infraestrutura/ }),
  ).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação da página' })).toHaveCount(0);

  await page.goto('/publicacoes/');
  const bibliography = page.getByRole('region', { name: 'Publicações científicas do NTC' });
  await expect(bibliography.getByRole('article')).toHaveCount(44);
  await expect(bibliography).toContainText('Heat Treatment and Lubrication');
});

test('Publicações apresenta 44 referências uniformes, navegação por ano e retorno suave ao topo', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/publicacoes/');

  const bibliography = page.getByRole('region', { name: 'Publicações científicas do NTC' });
  const intro = bibliography.locator('p[class*="sectionLead"]');
  await expect(intro).toContainText('produção científica');
  await expect(intro).not.toContainText(/acervo|histórico|site antigo/i);

  const records = bibliography.getByRole('article');
  await expect(records).toHaveCount(44);
  const sections = bibliography.locator('section[id^="publicacoes-"]');
  await expect(sections).toHaveCount(9);
  const nav = bibliography.getByRole('navigation', { name: 'Navegar por ano de publicação' });
  await expect(nav.getByRole('link')).toHaveCount(9);
  await expect(bibliography).toContainText('44 publicações');

  for (const record of await records.all()) {
    await expect(record.locator('h3')).not.toBeEmpty();
    await expect(record.locator('p[class*="publicationAuthors"]')).not.toBeEmpty();
    await expect(record.locator('p[class*="publicationSource"]')).not.toBeEmpty();
    await expect(record.locator('[class*="publicationNumber"]')).toHaveCount(0);
  }

  await expect(records.first()).toContainText(
    'Heat Treatment and Lubrication Analysis of the Surface Integrity',
  );
  await expect(records.last()).toContainText('Redes neurais artificiais aplicadas');
  await expect(records.getByRole('link')).toHaveCount(0);

  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'smooth');
  await nav.getByRole('link', { name: /2007/ }).click();
  await expect(page).toHaveURL(/#publicacoes-2007$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);

  const beforeTop = await page.evaluate(() => window.scrollY);
  const backToTop = bibliography.getByRole('link', { name: 'Voltar ao topo' });
  await expect(backToTop).toHaveAttribute('href', '#inicio-publicacoes');
  await backToTop.click();
  await expect(page).toHaveURL(/#inicio-publicacoes$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(beforeTop / 4);

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(sizes.document, `overflow em ${width}px`).toBeLessThanOrEqual(sizes.viewport);
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
});

test('Projetos organiza imagens e Apoio Técnico em cards proporcionais no desktop e celular', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/projetos/');

  const intro = page.locator('main p[class*="sectionLead"]');
  await expect(intro).toContainText('pesquisa em materiais compósitos');
  await expect(intro).not.toContainText('acervo histórico');

  const projects = page.getByRole('region', { name: 'Áreas de aplicação dos projetos do NTC' });
  const cards = projects.getByRole('article');
  await expect(cards).toHaveCount(6);
  const projectFrames = cards.locator('figure');
  await expect(projectFrames).toHaveCount(6);

  for (const frame of await projectFrames.all()) {
    await expect(frame).toHaveCSS('height', '174px');
    const img = frame.locator('img');
    await expect(img).toHaveCSS('object-fit', 'contain');
    await expect
      .poll(() =>
        img.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
      )
      .toBe(true);
    const fits = await frame.evaluate((element) => {
      const image = element.querySelector('img');
      if (!image) return false;
      const outer = element.getBoundingClientRect();
      const inner = image.getBoundingClientRect();
      return inner.width <= outer.width && inner.height <= outer.height;
    });
    expect(fits).toBe(true);
  }

  const support = page.getByRole('region', { name: 'Apoio Técnico' });
  const images = support.locator('img');
  await expect(images).toHaveCount(8);
  const supportCards = support.locator(
    '[data-layout="row"]:not(:first-child) > [data-layout="column"]',
  );
  await expect(supportCards).toHaveCount(8);
  for (const image of await images.all()) {
    await expect(image).toHaveCSS('object-fit', 'contain');
    await expect(image).toHaveCSS('object-position', '50% 50%');
  }

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const row = support.locator('[data-layout="row"]').nth(1);
    const cols = await row.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
    );
    expect(cols, `colunas do Apoio Técnico a ${width}px`).toBe(width <= 980 ? 2 : 4);
    const bounds = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(bounds.page, `overflow horizontal a ${width}px`).toBeLessThanOrEqual(bounds.viewport);
  }
});

test('Páginas institucionais não têm overflow mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/projetos/', '/publicacoes/', '/equipamentos/']) {
    await page.goto(path);
    const sizes = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(sizes.content, path).toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('arquivo de autor não atribui indevidamente todas as notícias a uma conta', async ({
  page,
}) => {
  await page.goto('/author/ntc-adm/');
  await expect(page.getByRole('heading', { name: 'Publicações do NTC' })).toBeVisible();
  await expect(page.getByText(/sem atribuição de autoria individual/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Consultar todas as publicações' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(0);
});

test('páginas institucionais não exibem referências a documentos internos', async ({ request }) => {
  for (const path of [
    '/como-solicitar-servicos/',
    '/gestao-da-qualidade/',
    '/modernizacao-2026/',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const $ = load(await response.text());
    const content = $('main').text().replace(/\s+/g, ' ');
    expect(content, path).not.toMatch(/Base informativa:|Referências:\s/);
    expect(content, path).not.toContain('documentação fornecida');
    expect(content, path).not.toContain('relatório de acompanhamento');
    expect(content, path).not.toMatch(
      /NTC–POL–00[12]|Organização da Documentação para Credenciamento/,
    );
    expect($('main h1').text().length, path).toBeGreaterThan(5);
    expect($('main section h2').length, path).toBeGreaterThan(0);
    expect($('main nav[aria-label="Conteúdo relacionado"] a').length, path).toBe(0);
  }
});

test('todas as páginas publicadas respondem localmente com título e conteúdo', async ({
  request,
}) => {
  test.setTimeout(60000);
  expect(localContentPages).toHaveLength(32);
  expect(localContentPages.filter((content) => content.kind === 'page')).toHaveLength(14);
  expect(localContentPages.filter((content) => content.kind === 'post')).toHaveLength(18);
  expect(
    localContentPages.some((content) => removedCourseSlugs.some((slug) => slug === content.slug)),
  ).toBe(false);
  for (const content of localContentPages) {
    const response = await request.get(content.localPath, { maxRedirects: 0 });
    expect(response.status(), content.localPath).toBe(200);
    const $ = load(await response.text());
    expect($('main h1').text(), content.localPath).toBe(content.title);
    expect($('main').text().length, content.localPath).toBeGreaterThan(content.title.length + 20);
    const hasContactForm =
      !['caracterizacao-de-materiais', 'projeto-de-p-e-d'].includes(content.slug) &&
      content.forms.some((form) => form.kind === 'contact');
    expect($('main form').length, content.localPath).toBe(hasContactForm ? 1 : 0);
    expect($('main a[href*="www.ntc.eng.br"]').length, content.localPath).toBe(0);
  }
});

test('links da Home, do rodapé e das notícias mantêm o visitante no novo site', async ({
  page,
  baseURL,
}) => {
  await page.goto('/');
  const homeLinks = await page
    .getByRole('main')
    .locator('a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  expect(homeLinks.length).toBeGreaterThan(10);
  expect(homeLinks.every((href) => href.startsWith('/') || href.startsWith('#'))).toBe(true);
  const footerLinks = await page
    .getByRole('navigation', { name: 'Navegação do rodapé' })
    .locator('a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  expect(footerLinks.every((href) => /^\/(?!\/)/.test(href))).toBe(true);
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Todas as notícias', exact: false })
    .click();
  await expect(page).toHaveURL(new URL('/ultimas-noticias/', baseURL!).href);
  const article = localContentPages.find((content) => content.kind === 'post')!;
  await page.getByRole('main').locator(`a[href="${article.localPath}"]`).first().click();
  await expect(page).toHaveURL(new URL(article.localPath, baseURL!).href);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(article.title);
});

test('submenus exclusivos, clique externo, Escape e foco', async ({ page }) => {
  await page.goto('/');
  await waitForInteractiveNavigation(page);
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const about = nav.getByRole('button', { name: 'Sobre o NTC' });
  const services = nav.getByRole('button', { name: 'Serviços' });
  await about.click();
  await expect(about).toHaveAttribute('aria-expanded', 'true');
  await services.click();
  await expect(about).toHaveAttribute('aria-expanded', 'false');
  await expect(services).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(
    nav.getByRole('link', { name: 'Caracterização de Materiais', exact: false }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(services).toBeFocused();
  await expect(services).toHaveAttribute('aria-expanded', 'false');
  await about.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(about).toHaveAttribute('aria-expanded', 'false');
});

test('menu mobile nativo, submenus, Escape e retorno à Home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const details = page.locator('#mobile-navigation-details');
  const toggle = details.locator(':scope > summary');
  await expect(details).not.toHaveAttribute('open', '');
  await toggle.click();
  await expect(details).toHaveAttribute('open', '');

  const nav = details.getByRole('navigation', { name: 'Navegação principal' });
  const about = nav.locator('details[data-group="about"]');
  const news = nav.locator('details[data-group="news"]');
  await about.locator('summary').click();
  await expect(about).toHaveAttribute('open', '');
  await expect(nav.getByRole('link', { name: 'Quem Somos' })).toBeVisible();

  await news.locator('summary').click();
  await expect(about).not.toHaveAttribute('open', '');
  await expect(news).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(news).not.toHaveAttribute('open', '');
  await expect(news.locator('summary')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(details).not.toHaveAttribute('open', '');
  await expect(toggle).toBeFocused();

  await toggle.click();
  await nav.getByRole('link', { name: 'Contato', exact: true }).click();
  await expect(page).toHaveURL(/\/contato\/$/);
  await expect(page.getByRole('heading', { name: 'Contato', exact: true })).toBeVisible();
  await expect(page.locator('#mobile-navigation-details')).not.toHaveAttribute('open', '');
  await page.getByRole('link', { name: 'NTC — página inicial' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Compósitos');
});

test('menu mobile abre sem JavaScript e permite navegar pela Home', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });

  try {
    const page = await context.newPage();
    await page.goto('/');
    const details = page.locator('#mobile-navigation-details');
    await expect(details).not.toHaveAttribute('open', '');

    await details.locator(':scope > summary').click();
    await expect(details).toHaveAttribute('open', '');
    const nav = details.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav.getByRole('link', { name: 'Home', exact: true })).toBeVisible();

    const about = nav.locator('details[data-group="about"]');
    await about.locator('summary').click();
    await expect(about).toHaveAttribute('open', '');
    const pageLink = nav.getByRole('link', { name: 'Quem Somos', exact: true });
    await expect(pageLink).toBeVisible();
    await pageLink.click();
    await expect(page).toHaveURL(/\/quem-somos\/$/);
    await expect(page.getByRole('heading', { name: 'Quem Somos', exact: true })).toBeVisible();

    await page.setViewportSize({ width: 320, height: 740 });
    const newDetails = page.locator('#mobile-navigation-details');
    await expect(newDetails.locator(':scope > summary')).toBeVisible();
    await newDetails.locator(':scope > summary').click();
    await expect(newDetails).toHaveAttribute('open', '');
    const services = newDetails.locator('details[data-group="services"]');
    await services.locator('summary').click();
    await expect(
      newDetails.getByRole('link', { name: 'Caracterização de Materiais' }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

for (const width of [320, 375, 390, 430, 600, 768, 1024, 1440]) {
  test(`páginas locais sem rolagem horizontal a ${width}px`, async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: 900 });
    for (const path of representativePaths) {
      await page.goto(path);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        path,
      ).toBe(true);
    }
  });
}

for (const path of representativePaths.filter((path) => !['/', '/contato/'].includes(path))) {
  test(`acessibilidade do conteúdo local de ${path}`, async ({ page }) => {
    test.setTimeout(60000);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(path);
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
        `${path} em ${width}px`,
      ).toEqual([]);
    }
  });
}

test('acessibilidade automatizada desktop, mobile e submenu aberto', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const path of ['/', '/contato/']) {
      await page.goto(path);
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
    }
    await waitForInteractiveNavigation(page);
    if (width < 1180) {
      const menu = page.locator('#mobile-navigation-details');
      await menu.locator(':scope > summary').click();
      await menu.locator('details[data-group="about"] > summary').click();
    } else {
      await page.getByRole('button', { name: 'Sobre o NTC' }).click();
    }
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  }
});

test('CSP permite hidratação, bloqueia indexação e troca nonce por resposta', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const response = await page.goto('/');
  expect(response?.headers()['x-robots-tag']).toContain('noindex');
  expect(response?.headers()['x-frame-options']).toBe('DENY');
  expect(response?.headers()['x-content-type-options']).toBe('nosniff');
  expect(response?.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(response?.headers()['permissions-policy']).toContain('camera=()');
  expect(response?.headers()['cache-control']).toContain('no-store');
  const csp = response?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("base-uri 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).toContain("form-action 'self'");
  expect(csp).not.toContain("form-action 'none'");
  expect(csp).not.toContain("'unsafe-eval'");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await waitForInteractiveNavigation(page);
  await page.getByRole('button', { name: 'Serviços' }).click();
  await expect(page.getByRole('button', { name: 'Serviços' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const second = await request.get('/');
  expect(second.headers()['content-security-policy']).not.toBe(csp);
  expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /');
  expect(errors).toEqual([]);
});

test('Gestão da Qualidade apresenta compromissos com leitura proporcional e sem alegar acreditação', async ({
  page,
}) => {
  await page.goto('/gestao-da-qualidade/');
  const main = page.getByRole('main');
  const introduction = main.locator('div[class*="introPanel"]');
  await expect(introduction).toContainText('O NTC adota práticas de gestão');
  await expect(introduction).toContainText('imparcialidade, a ética e a confidencialidade');
  const eyebrow = introduction.locator('span');
  await expect(eyebrow).toHaveText('Compromissos institucionais e imparcialidade');
  const eyebrowSize = await eyebrow.evaluate((element) =>
    parseFloat(getComputedStyle(element).fontSize),
  );
  expect(eyebrowSize).toBeLessThanOrEqual(14);

  const cards = main.locator('div[data-presentation="principles"] > section');
  await expect(cards).toHaveCount(4);
  for (const title of [
    'Política da Qualidade',
    'Imparcialidade',
    'Confidencialidade',
    'Adequação normativa e acreditação',
  ]) {
    await expect(cards.getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  }
  const accreditation = cards.filter({
    has: page.getByRole('heading', { name: 'Adequação normativa e acreditação' }),
  });
  await expect(accreditation).toContainText('ABNT NBR ISO/IEC 17025:2017');
  await expect(accreditation).toContainText('não significa que o processo esteja concluído');

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, 'overflow em ' + width + 'px').toBeLessThanOrEqual(sizes.viewport + 1);
    const titleSize = await cards
      .first()
      .getByRole('heading')
      .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(titleSize).toBeLessThan(24);
  }
});

test('Como Solicitar Serviços exibe triagem simples e quatro etapas responsivas', async ({
  page,
}) => {
  await page.goto('/como-solicitar-servicos/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Conte o que você precisa' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Etapas do atendimento' })).toBeVisible();

  const form = main.locator('form');
  await expect(form).toHaveCount(1);
  await form.getByLabel(/Nome completo/).fill('Pessoa de Teste');
  await form.getByLabel(/E-mail para contato/).fill('contato@example.test');
  await form.getByLabel(/Empresa ou instituição/).fill('Instituição Exemplo');
  await form.getByLabel(/Serviço desejado/).selectOption('Ensaios mecânicos');
  await form
    .getByLabel(/Descreva sua necessidade/)
    .fill('Solicitação de ensaios para amostras de compósito.');
  await expect(form.getByRole('button', { name: 'Preparar e-mail de solicitação' })).toBeVisible();
  await expect(main.getByText(/de acordo com as etapas de atendimento do NTC/)).toHaveCount(0);

  const cards = main.locator('div[data-presentation="steps"] > section:has(> span)');
  await expect(cards).toHaveCount(4);
  for (const title of [
    'Contato e avaliação',
    'Formalização',
    'Execução e resultados',
    'Faturamento e conclusão',
  ]) {
    await expect(cards.getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  }
  await expect(main.getByText(/O NTC emite relatórios de resultados, não laudos/)).toBeVisible();

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, 'overflow em ' + width + 'px').toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('Caracterização de Materiais organiza técnicas sem atendimento e orçamento', async ({
  page,
}) => {
  await page.goto('/caracterizacao-de-materiais/');
  const main = page.getByRole('main');
  const content = main.locator('[data-presentation="material-characterization"]');
  await expect(content).toHaveCount(1);
  await expect(
    content.getByRole('heading', {
      name: 'Técnicas de Caracterização de Materiais Compósitos',
    }),
  ).toBeVisible();

  const cards = content.getByRole('article');
  await expect(cards).toHaveCount(4);
  for (const [heading, count] of [
    ['Análise Físico-Química', 7],
    ['Análise Térmica', 5],
    ['Análise Mecânica', 7],
    ['Qualidade e Especificação', 3],
  ] as const) {
    const card = cards.filter({
      has: page.getByRole('heading', { name: heading, exact: true }),
    });
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('listitem')).toHaveCount(count);
  }

  await expect(
    main.getByRole('heading', { name: /solicite um orçamento|fale com o ntc/i }),
  ).toHaveCount(0);
  await expect(main.locator('form')).toHaveCount(0);
  await expect(content.getByRole('link')).toHaveCount(0);
  await expect(
    content.getByRole('img', {
      name: 'Imagem de compósitos estruturais utilizada na apresentação técnica do NTC',
    }),
  ).toHaveCount(1);

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, `overflow em ${width}px`).toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('P&D apresenta quatro eixos temáticos sem novos projetos e atendimento técnico', async ({
  page,
}) => {
  await page.goto('/projeto-de-p-e-d/');
  const main = page.getByRole('main');
  const content = main.locator('[data-presentation="research-development"]');
  await expect(content).toHaveCount(1);
  await expect(
    content.getByRole('heading', { name: 'Projetos de Inovação Tecnológica' }),
  ).toBeVisible();

  const cards = content.getByRole('article');
  await expect(cards).toHaveCount(4);
  for (const [heading, count] of [
    ['Atividades de P&D', 4],
    ['Aplicação', 4],
    ['Mercado Competitivo', 4],
    ['Resultados', 7],
  ] as const) {
    const card = cards.filter({
      has: page.getByRole('heading', { name: heading, exact: true }),
    });
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('listitem')).toHaveCount(count);
  }

  await expect(main.getByRole('heading', { name: 'Novos Projetos de P&D' })).toHaveCount(0);
  await expect(main.getByRole('heading', { name: 'Fale com o NTC' })).toHaveCount(0);
  await expect(main.locator('form')).toHaveCount(0);
  await expect(content.getByRole('link')).toHaveCount(0);
  await expect(
    content.getByRole('img', {
      name: 'Imagem do acervo institucional relacionada a pesquisa e desenvolvimento no NTC',
    }),
  ).toHaveCount(1);

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(sizes.content, `overflow em ${width}px`).toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('os cinco formulários restantes preservam obrigatoriedade e instruções técnicas', async ({
  page,
}) => {
  test.setTimeout(90000);
  for (const slug of [
    'contato',
    'analise-termica',
    'processamento-e-fabricacao',
    'ensaios-mecanicos',
    'ensaios-nao-destrutivos',
  ]) {
    await page.goto('/' + slug + '/');
    const form = page.getByRole('main').locator('form').first();
    await expect(form.locator('input[name="name"]')).toHaveAttribute('required', '');
    await expect(form.locator('input[name="email"]')).toHaveAttribute('required', '');
    const phone = form.locator('input[name="phone"]');
    const message = form.locator('textarea[name="message"]');
    if (slug === 'ensaios-mecanicos') {
      await expect(phone).toHaveAttribute('required', '');
    } else {
      await expect(phone).not.toHaveAttribute('required');
    }
    if (slug === 'contato') {
      await expect(form.locator('input[name="subject"]')).toBeVisible();
      await expect(message).not.toHaveAttribute('required');
    } else {
      await expect(form.locator('input[name="subject"]')).toHaveCount(0);
      await expect(message).toHaveAttribute('required', '');
    }
    if (['ensaios-mecanicos', 'ensaios-nao-destrutivos'].includes(slug)) {
      await expect(form.locator('input[name="testType"]')).toBeVisible();
      await expect(form.locator('input[name="samples"]')).toBeVisible();
      await expect(form.locator('textarea[name="conditions"]')).toBeVisible();
    } else {
      await expect(form.locator('input[name="testType"]')).toHaveCount(0);
    }
    await expect(form.getByRole('button', { name: 'Preparar e-mail' })).toBeVisible();
    await expect(
      page.getByText('O envio só acontece após sua confirmação no e-mail.', { exact: false }),
    ).toBeVisible();
  }
});

test('validação de telefone impede rascunho inválido para ensaios mecânicos', async ({ page }) => {
  await page.goto('/ensaios-mecanicos/');
  const form = page.getByRole('main').locator('form');
  await form.locator('input[name="name"]').fill('Maria Exemplo');
  await form.locator('input[name="email"]').fill('maria@example.com');
  await form.locator('input[name="phone"]').fill('12345');
  await form.locator('textarea[name="message"]').fill('Solicito orçamento para ensaio de tração.');
  await form.getByRole('button', { name: 'Preparar e-mail' }).click();
  await expect(form.getByRole('alert')).toContainText('telefone válido com DDD');
  await expect(
    page.getByRole('heading', { name: 'Mensagem preparada — ainda não enviada' }),
  ).toHaveCount(0);
});

test('rascunho técnico contém os campos preenchidos e permite copiar sem envio', async ({
  page,
}) => {
  await page.goto('/ensaios-nao-destrutivos/');
  const form = page.getByRole('main').locator('form');
  await form.locator('input[name="name"]').fill('Maria Exemplo');
  await form.locator('input[name="email"]').fill('maria@example.com');
  await form.locator('input[name="phone"]').fill('(35) 99999-9999');
  await form.locator('input[name="testType"]').fill('Ultrassom');
  await form.locator('input[name="samples"]').fill('10 amostras');
  await form.locator('textarea[name="conditions"]').fill('Temperatura ambiente');
  await form.locator('textarea[name="message"]').fill('Gostaria de solicitar um orçamento.');
  await form.getByRole('button', { name: 'Preparar e-mail' }).click();
  await expect(
    page.getByRole('heading', { name: 'Mensagem preparada — ainda não enviada' }),
  ).toBeVisible();
  const href = await page
    .getByRole('link', { name: 'Abrir aplicativo de e-mail' })
    .getAttribute('href');
  expect(href?.startsWith('mailto:ntc@ntc.eng.br?')).toBe(true);
  const parsed = new URL(href!);
  expect(parsed.searchParams.get('subject')).toContain('Ensaios Não Destrutivos');
  expect(parsed.searchParams.get('body')).toContain('Amostras: 10 amostras');
  expect(parsed.searchParams.get('body')).toContain('Tipo de ensaio: Ultrassom');
  expect(parsed.searchParams.get('body')).toContain('Condições particulares: Temperatura ambiente');
  await expect(page.getByLabel('Mensagem para copiar')).toHaveValue(/Maria Exemplo/);
  await expect(page.getByRole('button', { name: 'Copiar mensagem' })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as Window & { copiedDraft?: string }).copiedDraft = value;
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Copiar mensagem' }).click();
  await expect(page.getByRole('status')).toContainText('Mensagem copiada');
  const copied = await page.evaluate(
    () => (window as Window & { copiedDraft?: string }).copiedDraft,
  );
  expect(copied).toContain('Amostras: 10 amostras');
  expect(copied).toContain('Para: ntc@ntc.eng.br');

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('Permissão negada no teste');
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Copiar mensagem' }).click();
  await expect(page.getByRole('status')).toContainText('Não foi possível copiar automaticamente');

  await form.locator('input[name="name"]').fill('Outro nome');
  await expect(
    page.getByRole('heading', { name: 'Mensagem preparada — ainda não enviada' }),
  ).toHaveCount(0);
});

test('contato prepara e-mail local sem depender do serviço anterior', async ({ page }) => {
  await page.goto('/contato/');
  await expect(page.getByRole('heading', { name: 'Fale com o NTC' })).toBeVisible();
  await expect(page.getByRole('main').locator('form')).toHaveCount(1);
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Preparar e-mail' }),
  ).toBeVisible();
  await expect(
    page.getByRole('main').getByText('O envio só acontece após sua confirmação', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('main').locator('a[href*="www.ntc.eng.br"]')).toHaveCount(0);
  await expect(page.locator('a[href*="wa.me"]')).toHaveCount(0);
  const response = await page.goto('/endereco-inexistente/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('não foi encontrada');
});

test('contatos têm ícones e somente o perfil social confirmado está habilitado', async ({
  page,
}) => {
  await page.goto('/');
  for (const region of [page.getByRole('banner'), page.getByRole('contentinfo')]) {
    const phone = region.getByRole('link', { name: '(35) 3629-1948', exact: true });
    await expect(phone).toHaveAttribute('href', 'tel:+553536291948');
    await expect(phone.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    const linkedin = region.getByRole('link', { name: 'LinkedIn do NTC — abre em nova aba' });
    await expect(linkedin).toHaveAttribute(
      'href',
      'https://www.linkedin.com/company/ntc-nucleo-de-tecnologia-em-compositos/',
    );
    await expect(linkedin).toHaveAttribute('target', '_blank');
    await expect(linkedin).toHaveAttribute('rel', /noopener/);
    await expect(linkedin.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    const instagram = region.getByRole('button', { name: 'Instagram — indisponível no momento' });
    await instagram.click();
    await expect(instagram).toHaveAttribute('aria-expanded', 'true');
    await expect(region.getByRole('status')).toHaveText(
      'O canal de Instagram do NTC ainda não tem atendimento confirmado.',
    );
    await page.keyboard.press('Escape');
    await expect(instagram).toHaveAttribute('aria-expanded', 'false');
    await expect(instagram).toBeFocused();
    await instagram.click();
    await page.getByRole('heading', { level: 1 }).click();
    await expect(instagram).toHaveAttribute('aria-expanded', 'false');
  }
  const email = page.getByRole('contentinfo').getByRole('link', { name: 'ntc@ntc.eng.br' });
  await expect(email).toHaveAttribute('href', 'mailto:ntc@ntc.eng.br');
  await expect(email.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.getByRole('banner')).not.toContainText('Universidade Federal de Itajubá');
  await expect(page.locator('a[href*="instagram.com"], a[href*="wa.me"]')).toHaveCount(0);
});

test('WhatsApp permanece circular e fixo no celular, com aviso acessível enquanto não confirmado', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  const button = page.getByRole('button', { name: 'WhatsApp — indisponível no momento' });
  await expect(button).toBeVisible();
  await expect(button.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  const before = await button.boundingBox();
  expect(before?.width).toBe(56);
  expect(before?.height).toBe(56);
  await expect(button).toHaveCSS('border-radius', '50%');
  expect(before!.x + before!.width).toBeLessThanOrEqual(320 - 16);
  expect(before!.y + before!.height).toBeLessThanOrEqual(800 - 16);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const after = await button.boundingBox();
  expect(after?.x).toBe(before?.x);
  expect(after?.y).toBe(before?.y);
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const notice = page.getByRole('status').filter({ hasText: 'O canal de WhatsApp do NTC' });
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText(
    'O canal de WhatsApp do NTC ainda não tem atendimento confirmado.',
  );
  expect((await notice.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await expect(notice).toBeHidden();
  await button.click();
  await page.getByRole('contentinfo').getByText('Itajubá · Minas Gerais', { exact: true }).click();
  await expect(notice).toBeHidden();
  await expect(page.locator('a[href*="wa.me"], a[href*="api.whatsapp.com"]')).toHaveCount(0);
});

test('capturas para revisão visual sem alegar baseline aprovada', async ({ page }) => {
  test.setTimeout(120000);
  await mkdir('../artifacts', { recursive: true });
  for (const [name, width] of [
    ['desktop', 1440],
    ['mobile', 390],
  ] as const) {
    await page.setViewportSize({ width, height: 1000 });
    for (const [slug, path] of [
      ['home', '/'],
      ['quem-somos', '/quem-somos/'],
      ['equipamentos', '/equipamentos/'],
      ['publicacoes', '/publicacoes/'],
    ]) {
      await page.goto(path!);
      for (const img of await page.locator('img').all()) {
        await img.scrollIntoViewIfNeeded();
        await expect
          .poll(
            () =>
              img.evaluate(
                (element: HTMLImageElement) => element.complete && element.naturalWidth > 0,
              ),
            { timeout: 15000 },
          )
          .toBe(true);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `../artifacts/${slug}-${name}.png`, fullPage: true });
    }
  }
});

test('conteúdo institucional não expõe mensagens de migração ao visitante', async ({ request }) => {
  for (const path of [
    '/',
    '/quem-somos/',
    '/equipamentos/',
    '/parceiros/',
    '/publicacoes/',
    '/author/ntc-adm/',
    '/modernizacao-2026/',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const $ = load(await response.text());
    const text = $('main').text().replace(/\s+/g, ' ').trim();
    expect(text, path).not.toMatch(
      /site anterior|site antigo|site original|versão anterior do site|dados migrados|antes de publicação definitiva|prévia local/i,
    );
  }
});

test('coordenação institucional recupera retrato, formação e contatos verificados', async ({
  page,
}) => {
  await page.goto('/quem-somos/');
  const coordination = page.getByRole('region', { name: 'Coordenação do NTC' });
  await expect(coordination).toBeVisible();
  await expect(
    coordination.getByRole('heading', { name: 'Antonio Carlos Ancelotti Junior' }),
  ).toBeVisible();
  const portrait = coordination.getByRole('img', {
    name: 'Retrato institucional do Prof. Dr. Antonio Carlos Ancelotti Junior',
  });
  await expect(portrait).toBeVisible();
  await expect(portrait).toHaveAttribute('src', /antonio-carlos-ancelotti-junior\.webp/);
  await expect(
    coordination.getByText(/Engenheiro Mecânico pela Universidade Federal de Itajubá/),
  ).toBeVisible();
  await expect(
    coordination.getByText(/Doutor em Engenharia Aeronáutica e Mecânica pelo ITA/),
  ).toBeVisible();
  await expect(coordination.getByText(/Embraer \(2001–2011\)/)).toBeVisible();
  await expect(
    coordination.getByRole('link', {
      name: 'Currículo Lattes de Antonio Carlos Ancelotti Junior — abre em nova aba',
    }),
  ).toHaveAttribute('href', 'https://lattes.cnpq.br/1216552811518794');
  await expect(coordination.locator('a[href="mailto:ancelotti@unifei.edu.br"]')).toHaveCount(1);
});

test('links internos rolam suavemente, respeitando movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/quem-somos/');
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'smooth');
  const teamAnchor = page.getByRole('link', { name: 'Conheça a equipe' });
  await expect(teamAnchor).toHaveAttribute('href', '#equipe-atual');
  await teamAnchor.click();
  await expect(page).toHaveURL(/#equipe-atual$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
  await page.goto('/');
  const laboratories = page.getByRole('link', { name: 'Nossos laboratórios' });
  await expect(laboratories).toHaveAttribute('href', '#laboratorios');
  await laboratories.click();
  await expect(page).toHaveURL(/#laboratorios$/);
});

test('perfis usam avatar pequeno com inicial, sem foto genérica', async ({ request, page }) => {
  for (const person of teamRecords) {
    const response = await request.get(`/dt_team/${person.slug}/`);
    expect(response.status(), person.slug).toBe(200);
    const $ = load(await response.text());
    const profile = $('article[class*="profileDetail"]');
    expect(profile.length, person.slug).toBe(1);
    if (person.slug === 'diego-morais-junqueira') {
      const image = profile.find('img');
      expect(image.length, person.slug).toBe(1);
      expect(image.attr('alt')).toBe('Foto de Diego Morais Junqueira');
      expect(image.attr('src')).toContain('diego-morais-junqueira.webp');
      expect(profile.find('[role="img"]').length).toBe(0);
    } else {
      expect(profile.find('img').length, person.slug).toBe(0);
      const avatar = profile.find('[role="img"]');
      expect(avatar.length, person.slug).toBe(1);
      expect(avatar.text().trim(), person.slug).toBe(
        person.name.trim().charAt(0).toLocaleUpperCase('pt-BR'),
      );
      expect(avatar.attr('aria-label'), person.slug).toContain(person.name);
    }
    expect(profile.find('h2').text(), person.slug).toContain('Apresentação');
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/dt_team/rubens-augusto-carvalho-rafanhim/');
  const avatar = page.getByRole('img', {
    name: 'Avatar com a inicial do nome de Rubens Augusto Carvalho Rafanhim',
  });
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveCSS('border-radius', '50%');
  const small = await avatar.boundingBox();
  expect(small).not.toBeNull();
  expect(small?.width).toBeLessThanOrEqual(52);
  expect(small?.height).toBeLessThanOrEqual(52);
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(mobileOverflow).toBe(false);

  await page.setViewportSize({ width: 1280, height: 800 });
  const desktop = await avatar.boundingBox();
  expect(desktop?.width).toBeLessThanOrEqual(64);
  expect(desktop?.height).toBeLessThanOrEqual(64);
});

test('fotos, ordem e perfis individuais da equipe atual estão consistentes', async ({
  page,
  request,
}) => {
  await page.goto('/quem-somos/');
  const current = page.getByRole('region', { name: 'Equipe atual' });
  const names = await current.locator('article h3').allTextContents();
  expect(names).toEqual(currentTeam.map((member) => member.name));

  for (const member of currentTeam) {
    const card = current.locator('article').filter({ hasText: member.name });
    const cardPhoto = card.getByRole('img', { name: `Foto de ${member.name}` });
    await expect(cardPhoto).toBeVisible();
    await expect(cardPhoto).toHaveAttribute('src', new RegExp(`${member.slug}\\.webp`));
    await expect(cardPhoto).toHaveCSS('object-fit', 'cover');
    await expect(cardPhoto).not.toHaveCSS('transform', 'none');
    await expect(cardPhoto.locator('..')).toHaveCSS('overflow', 'hidden');
    await expect(card.getByRole('link', { name: 'Ver perfil' })).toHaveAttribute(
      'href',
      `/equipe/${member.slug}/`,
    );

    const imageResponse = await request.get(member.photo);
    expect(imageResponse.status(), member.slug).toBe(200);
    expect(imageResponse.headers()['content-type'], member.slug).toContain('image/webp');

    const response = await request.get(`/equipe/${member.slug}/`);
    expect(response.status(), member.slug).toBe(200);
    const $ = load(await response.text());
    expect($('main h1').text().trim(), member.slug).toBe(member.name);
    const portrait = $('article[class*="profileCard"] img');
    expect(portrait.length, member.slug).toBe(1);
    expect(portrait.attr('alt'), member.slug).toBe(`Foto de ${member.name}`);
    expect(portrait.attr('src'), member.slug).toContain(`${member.slug}.webp`);
    expect($(`a[href="mailto:${member.email}"]`).length, member.slug).toBeGreaterThan(0);
    if (member.lattes) {
      expect($(`a[href="${member.lattes}"]`).length, member.slug).toBeGreaterThan(0);
    } else {
      const lattesLinks = $('article[class*="profileCard"] a[aria-label^="Currículo Lattes de"]');
      expect(lattesLinks.length).toBe(0);
    }
    if (member.linkedin) {
      expect($(`a[href="${member.linkedin}"]`).length, member.slug).toBeGreaterThan(0);
    }
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/equipe/felipe-eduardo-ribeiro-silva/');
  const portrait = page.getByRole('img', { name: 'Foto de Felipe Eduardo Ribeiro Silva' });
  await expect(portrait).toBeVisible();
  await expect
    .poll(() => portrait.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('cartões de integrantes anteriores usam apresentação direta e link ao final', async ({
  page,
}) => {
  await page.goto('/quem-somos/');
  const former = page.getByRole('region', { name: 'Membros anteriores' });
  const summaries = former.locator('small[class*="formerBiography"]');
  await expect(summaries).toHaveCount(9);
  for (const summary of await summaries.allTextContents()) {
    expect(summary.length).toBeLessThan(220);
    expect(summary).not.toMatch(
      /(?:o perfil|a apresenta[cç][aã]o|a publica[cç][aã]o|as not[ií]cias|o curr[ií]culo|o arquivo) (?:registra|descreve|apresenta|destaca)/i,
    );
  }

  const rubens = former.locator('a[href="/dt_team/rubens-augusto-carvalho-rafanhim/"]');
  await expect(rubens).toContainText('Iniciação científica no NTC');
  await expect(rubens.locator('[class*="profileAction"]')).toHaveText(/Ver perfil/);
  const positions = await rubens.evaluate((card) => {
    const content = card.querySelector('[class*="formerContent"]');
    const action = card.querySelector('[class*="profileAction"]');
    const biography = card.querySelector('[class*="formerBiography"]');
    if (!content || !action || !biography) return null;
    return {
      layout: getComputedStyle(content).display,
      bottom: card.getBoundingClientRect().bottom - action.getBoundingClientRect().bottom,
      paddingTop: Number.parseFloat(getComputedStyle(action).paddingTop),
      gap: action.getBoundingClientRect().top - biography.getBoundingClientRect().bottom,
    };
  });
  expect(positions).not.toBeNull();
  expect(positions?.layout).toBe('flex');
  expect(positions?.bottom).toBeGreaterThanOrEqual(8);
  expect(positions?.paddingTop).toBeGreaterThanOrEqual(12);
  expect(positions?.gap).toBeGreaterThanOrEqual(0);
});

test('equipe atual e membros anteriores permanecem separados e com contatos acessíveis', async ({
  page,
}) => {
  await page.goto('/quem-somos/');
  const current = page.getByRole('region', { name: 'Equipe atual' });
  const former = page.getByRole('region', { name: 'Membros anteriores' });

  await expect(current).toBeVisible();
  await expect(former).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Equipe Atual', exact: true })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Membros Anteriores', exact: true })).toHaveCount(
    1,
  );
  await expect(page.getByRole('heading', { name: /Nossa Equipe/i })).toHaveCount(0);
  await expect(page.getByText('Undergraduate', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Faça parte do NTC' })).toHaveCount(0);
  await expect(current.locator('article')).toHaveCount(11);
  await expect(current.locator('a[href^="mailto:"]')).toHaveCount(11);
  await expect(current.getByRole('link', { name: /^LinkedIn de / })).toHaveCount(8);
  await expect(current.getByRole('link', { name: /^Currículo Lattes de / })).toHaveCount(10);
  await expect(former.locator('a[href^="/dt_team/"]')).toHaveCount(13);
  await expect(former.locator('a[href^="/dt_team/"], article')).toHaveCount(26);
  for (const [label, count] of [
    ['Graduação', 9],
    ['Mestrado', 3],
    ['Doutorado', 10],
    ['Pós-doutorado', 3],
    ['Outros integrantes', 1],
  ] as const) {
    const group = former.getByRole('group', { name: label, exact: true });
    await expect(group).toBeVisible();
    await expect(group.locator(':scope > a, :scope > article')).toHaveCount(count);
  }

  await expect(current).toContainText('Diego Morais Junqueira');
  await expect(former).not.toContainText('Diego Morais Junqueira');
  await expect(current.locator('a[href^="/equipe/"]')).toHaveCount(11);
  await expect(current.locator('img[alt^="Foto de "]')).toHaveCount(11);
  await expect(current.locator('a[href="/equipe/diego-morais-junqueira/"]')).toHaveCount(1);

  const linkedin = current.getByRole('link', {
    name: 'LinkedIn de Gustavo Henrique Maia dos Santos — abre em nova aba',
  });
  await expect(linkedin).toHaveAttribute('href', 'https://www.linkedin.com/in/gustavomaiaemt/');
  await expect(linkedin).toHaveAttribute('target', '_blank');
  await expect(linkedin).toHaveAttribute('rel', /noopener noreferrer/);

  const lattes = current.getByRole('link', {
    name: 'Currículo Lattes de Diego Morais Junqueira — abre em nova aba',
  });
  await expect(lattes).toHaveAttribute('href', 'https://lattes.cnpq.br/7336322947145042');
  await expect(lattes).toHaveAttribute('rel', /noopener noreferrer/);
  await expect(
    current.getByRole('link', { name: 'LinkedIn de Diego Morais Junqueira' }),
  ).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 800 });
  const widths = await current
    .locator('article')
    .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().width));
  expect(widths).toHaveLength(11);
  expect(widths.every((width) => width > 0 && width <= 320)).toBe(true);

  await page.goto('/dt_team/diego-morais-junqueira/');
  await expect(page.getByRole('heading', { name: 'Diego Morais Junqueira' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'equipe atual' })).toHaveAttribute(
    'href',
    '/quem-somos/#equipe-atual',
  );
});

test('todas as notícias históricas exibem artigo limpo, sem comentários ou autoria legada', async ({
  request,
  page,
}) => {
  test.setTimeout(120000);
  const removed = new Set<string>(removedCourseSlugs);
  const posts = localContentPages.filter((item) => item.kind === 'post' && !removed.has(item.slug));
  expect(posts).toHaveLength(18);

  for (const post of posts) {
    const response = await request.get(post.localPath);
    expect(response.status(), post.slug).toBe(200);
    const $ = load(await response.text());
    const main = $('main');
    const article = main.find('article[class*="postArticle"]');
    expect(main.find('h1').first().text().trim(), post.slug).toBe(post.title);
    expect(article.length, post.slug).toBe(1);
    expect(article.find('figure img').first().attr('src'), post.slug).toBeTruthy();
    expect(article.find('figure[class*="postFigure"] figcaption').length, post.slug).toBe(0);
    expect(article.text().trim().length, post.slug).toBeGreaterThan(50);
    expect(main.find('header time').length, post.slug).toBe(1);
    expect(main.text(), post.slug).not.toMatch(
      /Deixe um comentário|Cancelar resposta|Categories:|Category:|Autor:|Related Posts|Navegação de post:/,
    );
    expect(main.find('nav[aria-label="Navegação da página"]').length, post.slug).toBe(0);
  }

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/defesa-de-mestrado-realizada-com-sucesso/');
  await expect(
    page.getByRole('heading', { name: 'Defesa de Mestrado realizada com Sucesso!' }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: /Imagem de arquivo relacionada à publicação/ }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);
});

test('páginas internas não exibem barras de atalhos redundantes no encerramento', async ({
  request,
}) => {
  const paths = [
    '/',
    '/quem-somos/',
    '/projetos/',
    '/publicacoes/',
    '/contato/',
    '/acervo-historico/',
    '/author/ntc-adm/',
    '/2018/02/16/',
    '/como-solicitar-servicos/',
    '/gestao-da-qualidade/',
    '/modernizacao-2026/',
  ];
  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const $ = load(await response.text());
    expect($('main nav[aria-label="Navegação da página"]').length, path).toBe(0);
    expect($('main nav[aria-label="Conteúdo relacionado"]').length, path).toBe(0);
    expect(
      $('main a').filter((_, a) => $(a).text().trim() === 'Entre em contato →').length,
      path,
    ).toBe(0);
  }
});

test('cards de notícias têm resumo legível, imagem inteira e nenhuma legenda genérica', async ({
  page,
}) => {
  await page.goto('/ultimas-noticias/');
  const cards = page.locator('article[class*="newsCard"]');
  await expect(cards).toHaveCount(15);
  const target = cards.filter({
    hasText: 'O Coordenador do NTC apresenta trabalho em Congresso nos EUA',
  });
  await expect(target).toHaveCount(1);
  await expect(target.locator('figcaption')).toHaveCount(0);
  await expect(target.locator('p[class*="newsCardExcerpt"]')).not.toBeEmpty();
  const img = target.locator('img');
  await expect(img).toHaveCSS('object-fit', 'contain');
  await expect
    .poll(() =>
      img.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
    )
    .toBe(true);
});

test('páginas técnicas, institucionais e editoriais usam modelos adequados', async ({ page }) => {
  await page.goto('/ensaios-mecanicos/');
  await expect(page.locator('article[class*="technicalContent"]')).toHaveCount(1);
  await page.goto('/como-solicitar-servicos/');
  await expect(
    page.locator('div[data-presentation="steps"] > section:has(> span[aria-hidden="true"])'),
  ).toHaveCount(4);
  await page.goto('/gestao-da-qualidade/');
  await expect(page.locator('[data-presentation="principles"] > section')).toHaveCount(4);
  await page.goto('/modernizacao-2026/');
  await expect(page.locator('[data-presentation="programme"] > section')).toHaveCount(4);
  await page.goto('/publicacoes/');
  await expect(
    page.getByRole('region', { name: 'Publicações científicas do NTC' }).getByRole('article'),
  ).toHaveCount(44);
});

test('modelos representativos mantêm leitura móvel sem rolagem horizontal', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 320, height: 800 });
  for (const path of [
    '/ultimas-noticias/',
    '/defesa-de-mestrado-realizada-com-sucesso/',
    '/ensaios-mecanicos/',
    '/parceiros/',
    '/projetos/',
    '/como-solicitar-servicos/',
    '/acervo-historico/',
    '/busca/',
    '/contato/',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const widths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(widths.content, path).toBeLessThanOrEqual(widths.viewport + 1);
  }
});

test('capa original do congresso exibe enquadramento completo nas notícias', async ({ page }) => {
  const original = /4fbc3779a94f6120d238\.png/;
  await page.goto('/ultimas-noticias/');
  const card = page
    .locator('article[class*="newsCard"]')
    .filter({ hasText: 'O Coordenador do NTC apresenta trabalho em Congresso nos EUA' });
  const image = card.locator('img');
  await expect(image).toHaveAttribute('src', original);
  await expect(image).toHaveCSS('object-fit', 'contain');

  await card
    .getByRole('link', {
      name: 'O Coordenador do NTC apresenta trabalho em Congresso nos EUA',
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua/);
  const articleImage = page.locator('article[class*="postArticle"] img').first();
  await expect(articleImage).toHaveAttribute('src', original);
  await expect(articleImage).toHaveCSS('object-fit', 'contain');
});

test('cabeçalhos e fotos principais têm respiro visual sem voltar à Home', async ({ page }) => {
  for (const path of [
    '/publicacoes/',
    '/equipamentos/',
    '/contato/',
    '/como-solicitar-servicos/',
    '/gestao-da-qualidade/',
  ]) {
    await page.goto(path);
    const heading = page.locator('.page-heading');
    const visual = page.locator('.page-visual-shell');
    await expect(heading).toBeVisible();
    await expect(visual).toBeVisible();
    await expect(heading.getByRole('link', { name: /^(?:← )?(?:Home|Início)$/i })).toHaveCount(0);
    const gap = await visual.evaluate((node) => {
      const previous = node.previousElementSibling;
      return previous
        ? node.getBoundingClientRect().top - previous.getBoundingClientRect().bottom
        : 0;
    });
    expect(gap, path).toBeGreaterThanOrEqual(24);
  }
});

test('menu utiliza ícone de pesquisa acessível, sem o texto antigo Busca', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const search = nav.getByRole('link', { name: 'Pesquisar no site' });
  await expect(search).toHaveAttribute('href', '/busca/');
  await expect(search.locator('svg')).toHaveCount(1);
  await expect(search).not.toHaveText('Busca');
  await search.click();
  await expect(page).toHaveURL(/\/busca\/$/);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.locator('#mobile-navigation-details > summary').click();
  const mobileSearch = page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Pesquisar no site' });
  await expect(mobileSearch).toBeVisible();
  await mobileSearch.click();
  await expect(page).toHaveURL(/\/busca\/$/);
});
