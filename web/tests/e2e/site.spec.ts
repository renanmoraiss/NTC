import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { navigationDestinations, navigationGroups } from '../../src/lib/navigation';
import type { LocalContentPage } from '../../src/data/local-content';
import {
  partnerRecords,
  partnerCategoryDescriptions,
  partnerCategoryNames,
  teamRecords,
} from '../../src/lib/records';
import { currentTeam } from '../../src/lib/current-team';
import { isLaboratorySlug } from '../../src/lib/laboratory-pages';
import { physicalLaboratories, laboratoryHref } from '../../src/lib/report-infrastructure';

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

// Inspeciona o HTML da resposta sem navegação, hidratação ou execução de scripts.
// O conteúdo de template é inerte e nunca é inserido no documento.
async function inspectHtml(page: Page, html: string, selectors: string[]) {
  const result = await page.evaluate(
    ({ html, selectors }) => {
      const template = document.createElement('template');
      template.innerHTML = html;
      return Object.fromEntries(
        selectors.map((selector) => [
          selector,
          Array.from(template.content.querySelectorAll(selector), (element) => ({
            text: element.textContent ?? '',
            attrs: Object.fromEntries(
              Array.from(element.attributes, ({ name, value }) => [name, value]),
            ),
          })),
        ]),
      );
    },
    { html, selectors },
  );
  return (selector: string) => {
    const elements = result[selector];
    if (!Object.hasOwn(result, selector) || !elements) {
      throw new Error('Seletor não solicitado na inspeção HTML: ' + selector);
    }
    return elements;
  };
}

function combinedText(elements: { text: string }[]) {
  return elements.map((element) => element.text).join('');
}

// Aguarda a conclusão da hidratação do menu antes de testar interações React.
async function waitForInteractiveNavigation(page: Page) {
  await expect(page.locator('#primary-navigation')).toHaveAttribute('data-hydrated', 'true');
}

// Filtrar no dispatcher do Playwright, sem despachar cada recurso local ao callback.
// Um predicado de função também vira **/* no protocolo; usar RegExp serializável.
function externalOriginPattern(baseURL: string) {
  const origin = new URL(baseURL).origin;
  const escapedOrigin = origin.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  return new RegExp('^(?!' + escapedOrigin + '(?:/|$))');
}

async function installLocalOriginGuard(page: Page, baseURL: string) {
  const requests: string[] = [];
  await page.route(externalOriginPattern(baseURL), async (route) => {
    requests.push(route.request().url());
    await route.abort('blockedbyclient');
  });
  return requests;
}

// Todos os recursos devem vir deste servidor; requisições externas são bloqueadas.
test.beforeEach(async ({ page, baseURL }) => {
  externalRequests.set(page, await installLocalOriginGuard(page, baseURL!));
});

test.afterEach(async ({ page }) => {
  expect(externalRequests.get(page), 'O site não pode requisitar serviços de outra origem').toEqual(
    [],
  );
});

test('guarda de origem libera recursos locais e recusa outra origem antes de conectar', async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const matcher = externalOriginPattern(baseURL!);
  expect(matcher.test(origin + '/')).toBe(false);
  expect(matcher.test(origin + '/_next/static/chunks/fixture.js')).toBe(false);
  expect(matcher.test(origin + '/images/fixture.webp')).toBe(false);
  expect(matcher.test('http://127.0.0.1:1/')).toBe(true);
  expect(matcher.test('https://127.0.0.1:3100/')).toBe(true);
  expect(matcher.test('http://127.0.0.1.example.invalid:3100/')).toBe(true);
  expect(matcher.test('http://127.0.0.1:31001/')).toBe(true);

  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await waitForInteractiveNavigation(page);
  expect(externalRequests.get(page)).toEqual([]);

  // Outra origem sintética, no loopback e em porta efêmera segura.
  // Uma porta proibida pelo Chromium não provaria o bloqueio do nosso guard.
  let connections = 0;
  const probe = createServer((_request, response) => response.end('unexpected'));
  probe.on('connection', () => {
    connections += 1;
  });
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = probe.address();
    if (!address || typeof address === 'string') throw new Error('Endereço da fixture ausente.');
    const foreign = 'http://127.0.0.1:' + address.port + '/';
    const isolated = await browser.newPage({ baseURL });
    try {
      const blocked = await installLocalOriginGuard(isolated, baseURL!);
      await expect(isolated.goto(foreign)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
      expect(blocked).toEqual([foreign]);
      expect(connections).toBe(0);
    } finally {
      await isolated.close();
    }
  } finally {
    probe.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      probe.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('inspeção de HTML preserva conteúdo e atributos sem executar recursos', async ({ page }) => {
  const source = [
    '<!doctype html><html><head><meta name="generator" content="NTC"></head><body>',
    '<main><h1>NTC &amp; UNIFEI</h1><section><h2>A</h2><h2>B</h2></section>',
    '<img src="https://example.invalid/fixture.png" alt="Retrato">',
    '<script>document.body.dataset.inspectionExecuted = "yes";</script>',
    '</main></body></html>',
  ].join('');
  const html = await inspectHtml(page, source, [
    'meta[name="generator"]',
    'main h1',
    'main section h2',
    'main img',
    'main form',
  ]);
  expect(html('meta[name="generator"]')[0]?.attrs.content).toBe('NTC');
  expect(combinedText(html('main h1'))).toBe('NTC & UNIFEI');
  expect(html('main section h2').map(({ text }) => text)).toEqual(['A', 'B']);
  expect(html('main img')[0]?.attrs.alt).toBe('Retrato');
  expect(html('main img')[0]?.attrs.src).toBe('https://example.invalid/fixture.png');
  expect(html('main form')).toEqual([]);
  expect(() => html('main a')).toThrow('Seletor não solicitado');
  expect(await page.locator('main').count()).toBe(0);
  expect(await page.locator('body').getAttribute('data-inspection-executed')).toBeNull();
  expect(externalRequests.get(page)).toEqual([]);
});

test('Home apresenta foto principal sem legenda e cabeçalho com tipografia legível', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const figure = page.locator('main figure').first();
  await expect(figure.locator('img')).toBeVisible();
  await expect(figure.locator('figcaption')).toHaveCount(0);
  await expect(figure.locator('img')).toHaveCSS('height', /px$/);

  const navigation = page.locator('#primary-navigation');
  await expect(navigation.locator('a[href="/"]').first()).toHaveCSS('font-size', '13px');
  await expect(page.locator('header a[aria-label="NTC — página inicial"] > span')).toHaveCSS(
    'font-size',
    '13px',
  );

  await page.setViewportSize({ width: 430, height: 812 });
  await expect(page.locator('header a[aria-label="NTC — página inicial"] > span')).toHaveCSS(
    'font-size',
    '11px',
  );

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(figure.locator('img')).toBeVisible();
  await expect(page.locator('header a[aria-label="NTC — página inicial"] > span')).toHaveCSS(
    'font-size',
    '10px',
  );
  const contentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(contentWidth).toBeLessThanOrEqual(375);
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
    const expectedURL = new URL(destination.href, baseURL!).href;
    const documentRequests: string[] = [];
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        documentRequests.push(request.url());
      }
    });
    await link.click();
    await expect(page).toHaveURL(expectedURL, { timeout: 15000 });
    expect(documentRequests).toContain(expectedURL);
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

test('todos os 82 caminhos da aplicação respondem corretamente sem sistemas externos', async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(180000);
  expect(siteRoutePaths).toHaveLength(82);
  expect(new Set(siteRoutePaths).size).toBe(siteRoutePaths.length);

  for (const originalPath of siteRoutePaths) {
    const expectedPath = expectedRoutePath(originalPath);
    if (expectedPath !== originalPath) {
      const redirect = await request.get(originalPath, { maxRedirects: 0 });
      expect(redirect.status(), originalPath).toBe(originalPath === '/880-2/' ? 307 : 308);
      expect(redirect.headers().location, originalPath).toBe(expectedPath);
    }
    const response = await request.get(originalPath);
    const finalUrl = new URL(response.url());
    expect(response.status(), originalPath).toBe(200);
    expect(finalUrl.origin, originalPath).toBe(new URL(baseURL!).origin);
    expect(finalUrl.pathname, originalPath).toBe(expectedRoutePath(originalPath));
    const resourceSelector =
      'a[href], link[href], script[src], img[src], source[src], iframe[src], form[action]';
    const html = await inspectHtml(page, await response.text(), [
      'main h1',
      'main',
      resourceSelector,
      'meta[name="generator"]',
    ]);
    expect(combinedText(html('main h1')).trim().length, originalPath).toBeGreaterThan(0);
    const content = combinedText(html('main')).replace(/\s+/g, ' ').trim();
    expect(content.length, originalPath).toBeGreaterThan(20);
    expect(content, originalPath).not.toMatch(
      /site anterior|site antigo|site original|versão anterior do site|dados migrados|prévia local/i,
    );
    const oldCmsResources = html(resourceSelector).filter(({ attrs }) => {
      const target = attrs.href ?? attrs.src ?? attrs.action ?? '';
      return (
        /^(?:https?:)?\/\/(?:www\.)?ntc\.eng\.br(?:\/|$)/i.test(target) ||
        /(?:^|\/)(?:wp-content|wp-includes|wp-json|wp-admin|xmlrpc\.php)(?:\/|$)/i.test(target)
      );
    });
    expect(oldCmsResources.length, originalPath).toBe(0);
    expect(
      html('meta[name="generator"]').some(({ attrs }) => /WordPress/i.test(attrs.content ?? '')),
      originalPath,
    ).toBe(false);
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

test('Notícias reúne 14 registros sem eventos e preserva a página antiga', async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto('/ultimas-noticias/');
  const archive = page.getByRole('region', { name: 'Arquivo de notícias por ano' });
  const cards = archive.getByRole('article');
  await expect(cards).toHaveCount(14);

  const mainLinks = await cards
    .locator('h3 a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(new Set(mainLinks).size).toBe(14);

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
  await expect(oldPageCards).toHaveCount(4);
  const oldLinks = await oldPageCards
    .locator('h3 a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(oldLinks.every((link) => mainLinks.includes(link))).toBe(true);
  await waitForInteractiveNavigation(page);
  const pagination = page.getByRole('navigation', { name: 'Paginação das notícias' });
  const returnToNews = pagination.getByRole('link', { name: 'Notícias mais recentes' });
  await expect(returnToNews).toHaveAttribute('href', '/ultimas-noticias/');
  await returnToNews.click();
  await expect(page).toHaveURL(new URL('/ultimas-noticias/', baseURL!).href);

  for (const path of ['/ultimas-noticias/page/3/', '/eventos/page/2/', '/cursos/page/2/']) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test('Notícias e Eventos permitem consultar os anos sem legenda genérica ou rolagem lateral', async ({
  page,
}) => {
  for (const [slug, kind, label, count] of [
    ['ultimas-noticias', 'noticias', 'notícias', 14],
    ['eventos', 'eventos', 'eventos', 4],
  ] as const) {
    await page.goto('/' + slug + '/');
    const archive = page.getByRole('region', { name: 'Arquivo de ' + label + ' por ano' });
    await expect(archive.getByRole('article')).toHaveCount(count);
    const categories = await archive.locator('div[class*="newsCardMeta"] > span').allTextContents();
    expect(categories.map((category) => category.trim())).toEqual(
      Array(count).fill(kind === 'noticias' ? 'Notícia' : 'Evento'),
    );
    await expect(archive.locator('article img')).toHaveCount(count);
    await expect(archive.locator('article img').first()).toHaveCSS('object-fit', 'contain');
    await expect(archive.locator('figcaption')).toHaveCount(0);
    await expect(archive.getByText('Imagem do acervo do NTC')).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(
      /Selecione um ano para consultar os registros|Consulte os registros por ano e acesse/,
    );
    if (kind === 'eventos') {
      const cbecimat = archive.getByRole('article').filter({ hasText: '22° CBECIMAT' });
      await expect(cbecimat).toContainText('Alunos do NTC apresentam trabalhos');
    }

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
    await expect(page).toHaveURL(new RegExp('/' + slug + '/#' + kind + '-' + firstYear + '$'));
  }
});

test('busca local por texto e tipo mantém resultados dentro do site', async ({ page, baseURL }) => {
  await page.goto('/busca/');
  const main = page.getByRole('main');
  await expect(main).toContainText('Digite uma palavra-chave para começar a busca.');
  const olderNewsLink = main.getByRole('link', { name: 'Ver notícias anteriores' });
  await expect(olderNewsLink).toHaveAttribute('href', '/ultimas-noticias/');
  await expect(main).not.toContainText('explorar o acervo histórico');
  const form = page.getByRole('search');
  await form.getByRole('searchbox', { name: 'O que deseja encontrar?' }).fill('analise termica');
  await form.getByRole('combobox', { name: 'Tipo de conteúdo' }).selectOption('page');
  await form.getByRole('button', { name: 'Pesquisar' }).click();
  await expect(page).toHaveURL(/\/busca\/\?q=analise\+termica&tipo=page/);
  const item = main.getByRole('link', { name: 'Análise Térmica', exact: true });
  await expect(item).toHaveAttribute('href', '/analise-termica/');
  await expect(main.locator('a[href="/laboratorios/latreo/"]')).toBeVisible();
  // Testa somente a busca e a navegação pelo resultado, sem cliques artificiais no menu.
  await waitForInteractiveNavigation(page);
  await item.click();
  await expect(page).toHaveURL(new URL('/analise-termica/', baseURL!).href, { timeout: 15000 });
  await page.goto('/busca/?q=zzzxxyyconteudoinexistente');
  await expect(page.getByText('Nenhum conteúdo encontrado.')).toBeVisible();
});

test('anúncios de cursos sem conteúdo não são publicados', async ({ page, request }) => {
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

test('páginas removidas não aparecem na navegação nem na busca', async ({ request, page }) => {
  for (const path of ['/acervo-historico/', '/modernizacao-2026/']) {
    expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
  }
  for (const path of ['/', '/busca/', '/ultimas-noticias/', '/eventos/', '/projetos/']) {
    await page.goto(path);
    await expect(page.locator('a[href="/acervo-historico/"]')).toHaveCount(0);
    await expect(page.locator('a[href="/modernizacao-2026/"]')).toHaveCount(0);
    await expect(page.locator('#titulo-modernizacao')).toHaveCount(0);
  }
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
  await expect(intro).toContainText('Desenvolvemos e avaliamos materiais, processos e componentes');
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

test('páginas institucionais não exibem referências a documentos internos', async ({
  page,
  request,
}) => {
  for (const path of ['/como-solicitar-servicos/', '/gestao-da-qualidade/']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await inspectHtml(page, await response.text(), [
      'main',
      'main h1',
      'main section h2',
      'main nav[aria-label="Conteúdo relacionado"] a',
    ]);
    const content = combinedText(html('main')).replace(/\s+/g, ' ');
    expect(content, path).not.toMatch(/Base informativa:|Referências:\s/);
    expect(content, path).not.toContain('documentação fornecida');
    expect(content, path).not.toContain('relatório de acompanhamento');
    expect(content, path).not.toMatch(
      /NTC–POL–00[12]|Organização da Documentação para Credenciamento/,
    );
    expect(combinedText(html('main h1')).length, path).toBeGreaterThan(5);
    expect(html('main section h2').length, path).toBeGreaterThan(0);
    expect(html('main nav[aria-label="Conteúdo relacionado"] a').length, path).toBe(0);
  }
});

test('todas as páginas publicadas respondem localmente com título e conteúdo', async ({
  page,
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
    const html = await inspectHtml(page, await response.text(), [
      'main h1',
      'main',
      'main form',
      'main a[href*="www.ntc.eng.br"]',
    ]);
    expect(combinedText(html('main h1')), content.localPath).toBe(content.title);
    expect(combinedText(html('main')).length, content.localPath).toBeGreaterThan(
      content.title.length + 20,
    );
    const hasContactForm =
      !['caracterizacao-de-materiais', 'projeto-de-p-e-d'].includes(content.slug) &&
      !isLaboratorySlug(content.slug) &&
      content.forms.some((form) => form.kind === 'contact');
    expect(html('main form').length, content.localPath).toBe(hasContactForm ? 1 : 0);
    expect(html('main a[href*="www.ntc.eng.br"]').length, content.localPath).toBe(0);
  }
});

test('links da Home, do rodapé e das notícias mantêm o visitante no novo site', async ({
  page,
  baseURL,
}) => {
  await page.goto('/');
  await expect(page.getByRole('main')).not.toContainText('→');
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
  expect(footerLinks).not.toContain('/busca/');
  expect(footerLinks).not.toContain('/contato/');
  await waitForInteractiveNavigation(page);
  const allNewsLink = page
    .getByRole('main')
    .getByRole('link', { name: 'Todas as notícias', exact: false });
  await expect(allNewsLink).toHaveAttribute('href', '/ultimas-noticias/');
  await allNewsLink.click();
  await expect(page).toHaveURL(new URL('/ultimas-noticias/', baseURL!).href, {
    timeout: 15000,
  });
  const article = localContentPages.find(
    (content) => content.kind === 'post' && !content.categorySlugs.includes('eventos'),
  )!;
  const articleLink = page.getByRole('main').locator(`a[href="${article.localPath}"]`).first();
  await expect(articleLink).toBeVisible();
  await articleLink.click();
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
  await about.click();
  await expect(about).toHaveAttribute('aria-expanded', 'true');
  await nav.locator('#navigation-about').click({ position: { x: 2, y: 2 } });
  await expect(about).toHaveAttribute('aria-expanded', 'true');
  await page.locator('header').click({ position: { x: 2, y: 2 } });
  await expect(about).toHaveAttribute('aria-expanded', 'false');
});

test('menu mobile nativo, submenus, Escape e retorno à Home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitForInteractiveNavigation(page);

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

  await waitForInteractiveNavigation(page);
  await toggle.click();
  await about.locator('summary').click();
  await page.locator('header').click({ position: { x: 2, y: 2 } });
  await expect(details).not.toHaveAttribute('open', '');
  await expect(details.locator('details[data-group="about"]')).not.toHaveAttribute('open', '');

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

// Cada cenário tem orçamento e trace próprios, sem aumentar o timeout padrão.
for (const width of [1440, 390]) {
  for (const path of ['/', '/contato/']) {
    test(`acessibilidade automatizada de ${path} a ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(path);
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
        `${path} a ${width}px`,
      ).toEqual([]);
    });
  }

  test(`acessibilidade automatizada com submenu aberto a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/contato/');
    await waitForInteractiveNavigation(page);
    if (width < 1180) {
      const menu = page.locator('#mobile-navigation-details');
      await menu.locator(':scope > summary').click();
      await expect(menu).toHaveAttribute('open', '');
      const about = menu.locator('details[data-group="about"]');
      await about.locator('summary').click();
      await expect(about).toHaveAttribute('open', '');
    } else {
      const about = page.getByRole('button', { name: 'Sobre o NTC' });
      await about.click();
      await expect(about).toHaveAttribute('aria-expanded', 'true');
    }
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
      `submenu aberto a ${width}px`,
    ).toEqual([]);
  });
}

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
  await expect(introduction).toContainText('Adotamos práticas de gestão');
  await expect(introduction).toContainText('Imparcialidade, ética e confidencialidade');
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
  await expect(main.getByText(/Emitimos relatórios de resultados, não laudos/)).toBeVisible();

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
      name: 'Amostras de materiais compósitos estruturais',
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
      name: 'Atividade laboratorial de pesquisa e desenvolvimento em materiais compósitos',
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

test('o formulário geral de Contato permanece disponível e acessível', async ({ page }) => {
  await page.goto('/contato/');
  const form = page.getByRole('main').locator('form');
  await expect(form).toHaveCount(1);
  await expect(form.locator('input[name="name"]')).toHaveAttribute('required', '');
  await expect(form.locator('input[name="email"]')).toHaveAttribute('required', '');
  await expect(form.locator('input[name="phone"]')).not.toHaveAttribute('required');
  await expect(form.locator('textarea[name="message"]')).not.toHaveAttribute('required');
  await expect(form.locator('input[name="subject"]')).toBeVisible();
  await expect(form.locator('input[name="testType"]')).toHaveCount(0);
  await expect(form.getByRole('button', { name: 'Preparar e-mail' })).toBeVisible();
  await expect(
    page.getByText('O envio só acontece após sua confirmação no e-mail.', { exact: false }),
  ).toBeVisible();
});

test('laboratórios apresentam conteúdo técnico sem orçamento ou atendimento', async ({ page }) => {
  test.setTimeout(120000);
  for (const [slug, methods, photos, heading] of [
    ['analise-termica', 4, 1, 'Técnicas de análise'],
    ['processamento-e-fabricacao', 6, 1, 'Processos de fabricação'],
    ['ensaios-mecanicos', 4, 1, 'Modalidades de ensaio'],
    ['ensaios-nao-destrutivos', 4, 1, 'Métodos de inspeção'],
  ] as const) {
    await page.goto('/' + slug + '/');
    const main = page.getByRole('main');
    const content = main.locator('[data-presentation="laboratory"]');
    await expect(content).toBeVisible();
    await expect(content).toHaveAttribute('data-laboratory', slug);
    await expect(content.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(content.locator('article[class*="methodCard"]')).toHaveCount(methods);
    await expect(content.locator('figure')).toHaveCount(photos);
    await expect(main.locator('form')).toHaveCount(0);
    await expect(
      main.getByRole('heading', {
        name: /solicite um orçamento|solicitar orçamento|atendimento técnico|fale com o ntc/i,
      }),
    ).toHaveCount(0);
    await expect(main).not.toContainText(/solicite um orçamento|atendimento técnico/i);
    await expect(content.locator('a[href]')).toHaveCount(0);

    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }));
      expect(sizes.content, slug + ' em ' + width + 'px').toBeLessThanOrEqual(sizes.viewport + 1);
    }
  }
});

test('validação de telefone protege o formulário geral de Contato', async ({ page }) => {
  await page.goto('/contato/');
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

test('rascunho de Contato permite copiar a mensagem sem envio automático', async ({ page }) => {
  await page.goto('/contato/');
  const form = page.getByRole('main').locator('form');
  await form.locator('input[name="name"]').fill('Maria Exemplo');
  await form.locator('input[name="email"]').fill('maria@example.com');
  await form.locator('input[name="phone"]').fill('(35) 99999-9999');
  await form.locator('input[name="subject"]').fill('Consulta institucional');
  await form.locator('textarea[name="message"]').fill('Gostaria de conversar com a equipe.');
  await form.getByRole('button', { name: 'Preparar e-mail' }).click();
  await expect(
    page.getByRole('heading', { name: 'Mensagem preparada — ainda não enviada' }),
  ).toBeVisible();
  const href = await page
    .getByRole('link', { name: 'Abrir aplicativo de e-mail' })
    .getAttribute('href');
  expect(href?.startsWith('mailto:ntc@ntc.eng.br?')).toBe(true);
  const parsed = new URL(href!);
  expect(parsed.searchParams.get('subject')).toContain('Consulta institucional');
  expect(parsed.searchParams.get('body')).toContain('Gostaria de conversar com a equipe.');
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
  expect(copied).toContain('Gostaria de conversar com a equipe.');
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
  await page
    .getByRole('contentinfo')
    .getByText('Núcleo de Tecnologia em Compósitos — Itajubá, Minas Gerais', { exact: true })
    .click();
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

test('conteúdo institucional não expõe mensagens de migração ao visitante', async ({
  page,
  request,
}) => {
  for (const path of [
    '/',
    '/quem-somos/',
    '/equipamentos/',
    '/parceiros/',
    '/publicacoes/',
    '/author/ntc-adm/',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await inspectHtml(page, await response.text(), ['main']);
    const text = combinedText(html('main')).replace(/\s+/g, ' ').trim();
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
  ).toHaveAttribute('href', 'https://busca-cv-lattes.cnpq.br/curriculo/1216552811518794');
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
  const hero = page.locator('section[aria-labelledby="titulo-home"]');
  await expect(hero).not.toContainText('Universidade Federal de Itajubá');
  await expect(hero.getByRole('heading', { level: 1 })).toHaveText(
    'Núcleo de Tecnologia em Compósitos',
  );
  const laboratories = page.getByRole('link', { name: 'Nossos laboratórios' });
  await expect(laboratories).toHaveAttribute('href', '#laboratorios');
  await laboratories.click();
  await expect(page).toHaveURL(/#laboratorios$/);
});

test('perfis usam avatar pequeno com inicial, sem foto genérica', async ({ request, page }) => {
  for (const person of teamRecords) {
    const response = await request.get(`/dt_team/${person.slug}/`);
    expect(response.status(), person.slug).toBe(200);
    const profile = 'article[class*="profileDetail"]';
    const html = await inspectHtml(page, await response.text(), [
      profile,
      profile + ' img',
      profile + ' [role="img"]',
      profile + ' h2',
    ]);
    expect(html(profile).length, person.slug).toBe(1);
    const activeMember = currentTeam.find((member) => member.name === person.name);
    if (activeMember) {
      const image = html(profile + ' img');
      expect(image.length, person.slug).toBe(1);
      expect(image[0]?.attrs.alt).toBe(`Foto de ${activeMember.name}`);
      expect(image[0]?.attrs.src).toContain(`${activeMember.slug}.webp`);
      expect(html(profile + ' [role="img"]').length).toBe(0);
    } else {
      expect(html(profile + ' img').length, person.slug).toBe(0);
      const avatar = html(profile + ' [role="img"]');
      expect(avatar.length, person.slug).toBe(1);
      expect(combinedText(avatar).trim(), person.slug).toBe(
        person.name.trim().charAt(0).toLocaleUpperCase('pt-BR'),
      );
      expect(avatar[0]?.attrs['aria-label'], person.slug).toContain(person.name);
    }
    expect(combinedText(html(profile + ' h2')), person.slug).toContain('Apresentação');
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/dt_team/gabriel-barban/');
  const avatar = page.getByRole('img', {
    name: 'Avatar com a inicial do nome de Gabriel Bissaro Barban',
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
    const profile = 'article[class*="profileCard"]';
    const html = await inspectHtml(page, await response.text(), [
      'main h1',
      profile + ' img',
      'a[href]',
      profile + ' a[href^="mailto:"]',
      profile + ' a[aria-label^="Currículo Lattes de"]',
    ]);
    expect(combinedText(html('main h1')).trim(), member.slug).toBe(member.name);
    const portrait = html(profile + ' img');
    expect(portrait.length, member.slug).toBe(1);
    expect(portrait[0]?.attrs.alt, member.slug).toBe(`Foto de ${member.name}`);
    expect(portrait[0]?.attrs.src, member.slug).toContain(`${member.slug}.webp`);
    const hrefs = html('a[href]').map(({ attrs }) => attrs.href);
    if (member.email) {
      expect(hrefs, member.slug).toContain(`mailto:${member.email}`);
    } else {
      expect(html(profile + ' a[href^="mailto:"]').length, member.slug).toBe(0);
    }
    if (member.lattes) {
      expect(hrefs, member.slug).toContain(member.lattes);
    } else {
      expect(html(profile + ' a[aria-label^="Currículo Lattes de"]').length).toBe(0);
    }
    if (member.linkedin) {
      expect(hrefs, member.slug).toContain(member.linkedin);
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
  await expect(summaries).toHaveCount(8);
  for (const summary of await summaries.allTextContents()) {
    expect(summary.length).toBeLessThan(220);
    expect(summary).not.toMatch(
      /(?:o perfil|a apresenta[cç][aã]o|a publica[cç][aã]o|as not[ií]cias|o curr[ií]culo|o arquivo) (?:registra|descreve|apresenta|destaca)/i,
    );
  }

  const gabriel = former.locator('a[href="/dt_team/gabriel-barban/"]');
  await expect(gabriel).toContainText('Atuação em fabricação e caracterização de compósitos.');
  await expect(gabriel.locator('[class*="profileAction"]')).toHaveText(/Ver perfil/);
  const positions = await gabriel.evaluate((card) => {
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

test('Quem Somos não mantém galeria excluída nem link quebrado', async ({ page, request }) => {
  await page.goto('/quem-somos/');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Conheça nossas instalações' })).toHaveCount(0);
  await expect(main.locator('a[href="/dt_gallery/quem-somos/"]')).toHaveCount(0);

  const removed = await request.get('/dt_gallery/quem-somos/', { maxRedirects: 0 });
  expect(removed.status()).toBe(404);

  await page.goto('/dt_gallery_category/geral/');
  await expect(page.getByRole('main').locator('a[href="/dt_gallery/quem-somos/"]')).toHaveCount(0);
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
  await expect(current.locator('article')).toHaveCount(12);
  await expect(current.locator('a[href^="mailto:"]')).toHaveCount(11);
  await expect(current.getByRole('link', { name: /^LinkedIn de / })).toHaveCount(9);
  await expect(current.getByRole('link', { name: /^Currículo Lattes de / })).toHaveCount(11);
  await expect(current.locator('svg[data-profile-brand="linkedin"]')).toHaveCount(9);
  await expect(current.locator('svg[data-profile-brand="lattes"]')).toHaveCount(11);
  const brandLinks = current.locator('a:has(svg[data-profile-brand])');
  for (const link of await brandLinks.all()) {
    await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(link).toHaveCSS('border-top-width', '0px');
    await expect(link).toHaveText('');
    await expect(link.locator('svg')).toHaveAttribute('width', '26');
  }
  await expect(former.locator('a[href^="/dt_team/"]')).toHaveCount(12);
  await expect(former.locator('a[href^="/dt_team/"], article')).toHaveCount(25);
  for (const [label, count] of [
    ['Graduação', 8],
    ['Mestrado', 3],
    ['Doutorado', 11],
    ['Pós-doutorado', 3],
  ] as const) {
    const group = former.getByRole('group', { name: label, exact: true });
    await expect(group).toBeVisible();
    await expect(group.locator(':scope > a, :scope > article')).toHaveCount(count);
  }

  await expect(current).toContainText('Diego Morais Junqueira');
  await expect(former).not.toContainText('Diego Morais Junqueira');
  const rubens = current.locator('article').filter({ hasText: 'Rubens Augusto Carvalho Rafanhim' });
  await expect(rubens).toHaveCount(1);
  await expect(rubens.locator('a[href^="mailto:"]')).toHaveCount(0);
  await expect(rubens.getByRole('link', { name: /^LinkedIn de / })).toHaveAttribute(
    'href',
    'https://www.linkedin.com/in/rubens-augusto-b742ba101',
  );
  await expect(rubens.getByRole('link', { name: /^Currículo Lattes de / })).toHaveAttribute(
    'href',
    'https://busca-cv-lattes.cnpq.br/curriculo/0699437141025896',
  );
  await expect(former).not.toContainText('Rubens Augusto Carvalho Rafanhim');
  await expect(former).toContainText(
    'Profissionais e estudantes que fizeram parte da nossa equipe.',
  );
  await expect(former).not.toContainText('A organização abaixo acompanha as categorias');
  await expect(former.getByRole('heading', { name: 'Outros integrantes' })).toHaveCount(0);
  await expect(
    former.getByRole('group', { name: 'Doutorado' }).getByRole('link', {
      name: /Daniel Consoli Silveira/,
    }),
  ).toHaveCount(1);
  await expect(current.locator('a[href^="/equipe/"]')).toHaveCount(12);
  await expect(current.locator('img[alt^="Foto de "]')).toHaveCount(12);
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
  await expect(lattes).toHaveAttribute(
    'href',
    'https://busca-cv-lattes.cnpq.br/curriculo/7336322947145042',
  );
  await expect(lattes).toHaveAttribute('rel', /noopener noreferrer/);
  await expect(
    current.getByRole('link', { name: 'LinkedIn de Diego Morais Junqueira' }),
  ).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 800 });
  const widths = await current
    .locator('article')
    .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().width));
  expect(widths).toHaveLength(12);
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
    const article = 'main article[class*="postArticle"]';
    const html = await inspectHtml(page, await response.text(), [
      'main',
      'main h1',
      article,
      article + ' figure img',
      'main header time',
      'main nav[aria-label="Navegação da página"]',
    ]);
    expect(html('main h1')[0]?.text.trim(), post.slug).toBe(post.title);
    expect(html(article).length, post.slug).toBe(1);
    expect(html(article + ' figure img')[0]?.attrs.src, post.slug).toBeTruthy();
    expect(combinedText(html(article)).trim().length, post.slug).toBeGreaterThan(50);
    expect(html('main header time').length, post.slug).toBe(1);
    expect(combinedText(html('main')), post.slug).not.toMatch(
      /Deixe um comentário|Cancelar resposta|Categories:|Category:|Autor:|Related Posts|Navegação de post:/,
    );
    expect(html('main nav[aria-label="Navegação da página"]').length, post.slug).toBe(0);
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
  page,
  request,
}) => {
  const paths = [
    '/',
    '/quem-somos/',
    '/projetos/',
    '/publicacoes/',
    '/contato/',
    '/author/ntc-adm/',
    '/2018/02/16/',
    '/como-solicitar-servicos/',
    '/gestao-da-qualidade/',
  ];
  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await inspectHtml(page, await response.text(), [
      'main nav[aria-label="Navegação da página"]',
      'main nav[aria-label="Conteúdo relacionado"]',
      'main a',
    ]);
    expect(html('main nav[aria-label="Navegação da página"]').length, path).toBe(0);
    expect(html('main nav[aria-label="Conteúdo relacionado"]').length, path).toBe(0);
    expect(
      html('main a').filter(({ text }) => text.trim() === 'Entre em contato →').length,
      path,
    ).toBe(0);
  }
});

test('cards de notícias têm resumo legível, imagem inteira e nenhuma legenda genérica', async ({
  page,
}) => {
  await page.goto('/ultimas-noticias/');
  const cards = page.locator('article[class*="newsCard"]');
  await expect(cards).toHaveCount(14);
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
  await expect(page.locator('[data-presentation="laboratory"]')).toHaveCount(1);
  await page.goto('/como-solicitar-servicos/');
  await expect(
    page.locator('div[data-presentation="steps"] > section:has(> span[aria-hidden="true"])'),
  ).toHaveCount(4);
  await page.goto('/gestao-da-qualidade/');
  await expect(page.locator('[data-presentation="principles"] > section')).toHaveCount(4);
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

test('laboratórios físicos têm apresentação concisa e responsiva', async ({ page, request }) => {
  test.setTimeout(120000);
  const equipment = await inspectHtml(page, await (await request.get('/equipamentos/')).text(), [
    '#physical-labs-title',
    '#software-title',
  ]);
  expect(equipment('#physical-labs-title').length).toBe(1);
  expect(equipment('#software-title').length).toBe(1);
  await page.goto('/');
  const directory = page.locator('#laboratorios');
  const services = page.locator('section[aria-labelledby="servicos-title"]');
  await expect(services.getByRole('heading', { name: 'Nossos serviços' })).toBeVisible();
  for (const path of [
    '/analise-termica/',
    '/processamento-e-fabricacao/',
    '/ensaios-mecanicos/',
    '/ensaios-nao-destrutivos/',
  ]) {
    await expect(directory.locator(`a[href="${path}"]`)).toHaveCount(1);
    await expect(services.locator(`a[href="${path}"]`)).toHaveCount(0);
  }
  for (const path of [
    '/caracterizacao-de-materiais/',
    '/projeto-de-p-e-d/',
    '/cursos/',
    '/gestao-da-qualidade/',
    '/como-solicitar-servicos/',
  ]) {
    await expect(services.locator(`a[href="${path}"]`)).toHaveCount(1);
  }
  await expect(page.locator('#titulo-qualidade')).toHaveText(
    'Infraestrutura e gestão da qualidade',
  );
  await expect(page.getByRole('main')).not.toContainText('informações documentadas em 2026');
  for (const lab of physicalLaboratories) {
    await page.goto(laboratoryHref(lab));
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toContainText(lab.code);
    await expect(main.locator('#lab-focus + ul li')).toHaveCount(3);
    const highlights = main.locator('#lab-equipment + ul li');
    expect(await highlights.count()).toBeLessThanOrEqual(4);
    expect(await main.locator('img[src*="/images/relatorio-ntc/"]').count()).toBeLessThanOrEqual(2);
    await expect(main).not.toContainText('Ano de aquisição informado');
    await expect(main).not.toContainText('Instalações:');
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }));
      expect(sizes.content, lab.slug + ' em ' + width + 'px').toBeLessThanOrEqual(
        sizes.viewport + 1,
      );
    }
  }
});
