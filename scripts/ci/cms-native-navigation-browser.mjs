import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { isLocalPersistenceAllowed } from './environment.mts';
import { DRAFT_STRUCTURE_MAX_BYTES, DRAFT_REQUEST_MAX_BYTES } from './native-draft-structure-contract.mts';

const origin = 'http://127.0.0.1:3201';
const preview = origin + '/ntc-admin-preview';
const nativeAdmin = origin + '/ntc-native-admin';
const allowed = /^http:\/\/127\.0\.0\.1:3201(?:\/|$)/;

export async function verifyNativeNavigationBrowser({
  password,
  administrator,
  administratorOther,
  expiryCookie,
  expireEditorialSession,
  editor,
  author,
  content,
  withPublicationHistoryFixture,
}) {
  const review = process.env.NTC_CMS_NAVIGATION_REVIEW === '1';
  if (
    review &&
    (!isLocalPersistenceAllowed() ||
      process.env.NTC_CMS_NATIVE_NEXT_LOCAL !== '1' ||
      !process.stdin.isTTY ||
      !process.env.DISPLAY)
  ) {
    throw new Error('Avaliação visual permitida somente na fixture local com terminal e display.');
  }
  const browser = await chromium.launch({ headless: !review });
  let stage = 'contexto';
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'block',
      colorScheme: 'dark',
    });
    await context.route(/.*/, (route) => {
      return allowed.test(route.request().url()) ? route.continue() : route.abort();
    });
    await context.routeWebSocket('**/*', (socket) => {
      if (new URL(socket.url()).host === '127.0.0.1:3201') socket.connectToServer();
      else socket.close();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(60000);

    async function useCookie(cookie) {
      await context.clearCookies();
      if (!cookie) return;
      const prefix = 'ntc-native-ci-token=';
      assert.ok(cookie.startsWith(prefix));
      await context.addCookies([
        {
          name: 'ntc-native-ci-token',
          value: cookie.slice(prefix.length),
          url: origin,
          httpOnly: true,
          sameSite: 'Strict',
        },
      ]);
    }

    async function refresh(
      expected,
      message = expected === 200 ? 'Coleções disponíveis' : 'Acesso indisponível',
    ) {
      const response = page.waitForResponse(
        (result) => result.url() === origin + '/api/ntc/admin/navigation',
      );
      await page.getByRole('button', { name: 'Atualizar coleções' }).click();
      assert.equal((await response).status(), expected);
      const status = page.getByRole('status');
      await status.filter({ hasText: message }).waitFor({ state: 'visible' });
    }

    async function readRecords(
      expected,
      message = expected === 200 ? 'Registros disponíveis' : 'Consulta indisponível',
    ) {
      const response = page.waitForResponse(
        (result) => result.url() === origin + '/api/ntc/admin/content',
      );
      await page.getByRole('button', { name: 'Consultar', exact: true }).click();
      assert.equal((await response).status(), expected);
      const status = page.locator('[data-ntc-content-status]');
      await status.filter({ hasText: message }).waitFor({ state: 'visible' });
    }

    stage = 'shell anônimo';
    const initial = await page.goto(preview);
    assert.equal(initial?.status(), 200);
    assert.match(initial.headers()['cache-control'] ?? '', /no-store/i);
    assert.equal(await page.title(), 'Gestão de conteúdo | NTC / UNIFEI');
    assert.equal(await page.locator('html').getAttribute('lang'), 'pt-BR');
    await page.getByRole('heading', { name: 'Gestão de conteúdo' }).waitFor();
    const items = page.locator('[data-collection]');
    assert.equal(await items.count(), 0);
    await refresh(401);
    assert.equal(await items.count(), 0);

    stage = 'senha sem MFA';
    await useCookie(password);
    await refresh(403);
    assert.equal(await items.count(), 0);

    stage = 'três papéis com MFA';
    for (const [cookie, count] of [
      [administrator, 11],
      [editor, 10],
      [author, 10],
    ]) {
      await useCookie(cookie);
      await refresh(200);
      assert.equal(await items.count(), count);
      assert.equal(await page.locator('[data-collection="users"]').count(), count === 11 ? 1 : 0);
      assert.equal(await page.locator('a[href*="/admin/collections"]').count(), 0);
    }

    stage = 'resposta inválida da navegação';
    const item = { slug: 'entries', group: 'Conteúdo editorial', columns: ['title'] };
    for (const collections of [[item, item], [{ ...item, slug: ['entries'] }]]) {
      await page.route(
        origin + '/api/ntc/admin/navigation',
        (route) => route.fulfill({ json: { operationsEnabled: false, collections } }),
        { times: 1 },
      );
      await refresh(200, 'Acesso indisponível');
      assert.equal(await items.count(), 0);
    }
    await refresh(200);
    assert.equal(await items.count(), 10);
    console.log('OK: navegação rejeitou slugs duplicados ou inválidos e recuperou a lista válida.');

    stage = 'layout móvel';
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    stage = 'recusa limpa metadados anteriores';
    await useCookie(null);
    await refresh(401);
    assert.equal(await items.count(), 0);
    console.log('OK: navegação administrativa real no Chromium, três papéis e recusas.');

    stage = 'painel nativo sem sessão';
    await page.goto(nativeAdmin);
    await page.waitForURL(preview);
    assert.equal(await page.locator('[data-ntc-native-dashboard]').count(), 0);
    stage = 'painel nativo com senha isolada';
    await useCookie(password);
    await page.goto(nativeAdmin);
    await page.waitForURL(preview);
    assert.equal(await page.locator('[data-ntc-native-dashboard]').count(), 0);

    stage = 'painel nativo com parâmetros de consulta';
    await useCookie(administrator);
    await page.goto(nativeAdmin + '?view=preview');
    await page.waitForURL(preview);
    assert.equal(await page.locator('[data-ntc-native-dashboard]').count(), 0);
    console.log('OK: painel nativo redirecionou a consulta com parâmetros, mesmo com MFA.');

    stage = 'painel nativo autenticado';
    for (const [cookie, count] of [
      [administrator, 11],
      [editor, 10],
      [author, 10],
    ]) {
      await useCookie(cookie);
      const response = await page.goto(nativeAdmin);
      assert.equal(response?.status(), 200);
      await page.waitForURL(nativeAdmin);
      await page.locator('[data-ntc-native-dashboard]').waitFor({ state: 'visible' });
      assert.ok((await page.title()).includes('NTC / UNIFEI'));
      assert.equal(await page.locator('html').getAttribute('lang'), 'pt');
      await refresh(200);
      assert.equal(await items.count(), count);
      assert.equal(await page.locator('[data-collection="users"]').count(), count === 11 ? 1 : 0);
      await readRecords(200);
      const records = page.locator('[data-ntc-record]');
      assert.equal(await records.count(), cookie === author ? 2 : 3);
      assert.equal(await page.locator('[data-ntc-record="' + content.own.id + '"]').count(), 1);
      assert.equal(await page.locator('[data-ntc-record="' + content.draft.id + '"]').count(), 1);
      const other = page.locator('[data-ntc-record="' + content.foreign.id + '"]');
      assert.equal(await other.count(), cookie === author ? 0 : 1);
    }

    stage = 'cursor inválido da consulta de registros';
    const docs = Array.from({ length: 20 }, (_, index) => ({
      id: index + 1,
      title: null,
      status: null,
    }));
    await page.route(
      origin + '/api/ntc/admin/content',
      (route) => route.fulfill({ json: { collection: 'entries', docs, next: 19 } }),
      { times: 1 },
    );
    const records = page.locator('[data-ntc-record]');
    await readRecords(200, 'Consulta indisponível');
    assert.equal(await records.count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Próxima página', exact: true }).count(), 0);
    await readRecords(200);
    assert.equal(await records.count(), 2);
    console.log('OK: consulta recusou cursor inválido e recuperou os registros autorizados.');

    stage = 'editorial real pelo navegador';
    const draftStatus = page.locator('[data-ntc-draft-status]');
    async function draftAction(button, expected, message) {
      const budget = await page
        .locator('[data-ntc-draft-budget]')
        .getAttribute('data-ntc-draft-budget');
      const response = page.waitForResponse(
        (result) => result.url() === origin + '/api/ntc/admin/drafts',
      );
      await page.getByRole('button', { name: button, exact: true }).click();
      const result = await response;
      assert.equal(result.status(), expected);
      if (button !== 'Abrir rascunho') {
        assert.equal(Number(budget), Buffer.byteLength(result.request().postData(), 'utf8'));
      }
      await draftStatus.filter({ hasText: message }).waitFor({ state: 'visible' });
      return result;
    }
    stage = 'vínculo antes da primeira gravação';
    assert.equal(await page.getByLabel('Título do rascunho').isDisabled(), true);
    await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
    await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
    await page.getByLabel('Identificador estável').fill('native-own');
    await page.getByLabel('Título do rascunho').fill('Rascunho no navegador');
    const literalMarkup = 'Prova visual sintética <img src=x onerror=alert(1)>';
    await page.getByLabel('Resumo do rascunho').fill(literalMarkup);
    stage = 'foco e tamanho do editor estruturado';
    const addHeading = page.getByRole('button', { name: 'Adicionar título de seção', exact: true });
    const block = (index) => page.locator('[data-ntc-draft-block="' + index + '"]');
    const focused = (locator) => locator.evaluate((element) => element === document.activeElement);
    await addHeading.press('Enter');
    assert.ok(await focused(block(0)));
    await page.getByRole('button', { name: 'Remover bloco', exact: true }).press('Enter');
    assert.ok(
      await focused(page.getByRole('button', { name: 'Adicionar parágrafo', exact: true })),
    );
    await addHeading.press('Enter');
    assert.ok(await focused(block(0)));
    await page.getByLabel('Título do bloco 1').fill('Seção visual');
    await page.getByRole('button', { name: 'Adicionar parágrafo', exact: true }).press('Enter');
    assert.ok(await focused(block(1)));
    await page.getByLabel('Texto do bloco 2 — trecho 1').fill('Parágrafo visual');
    await page.getByRole('button', { name: 'Subir bloco', exact: true }).nth(1).press('Enter');
    assert.ok(await focused(block(0)));
    assert.equal(
      await page.getByLabel('Texto do bloco 1 — trecho 1').inputValue(),
      'Parágrafo visual',
    );
    await block(0).getByLabel('Formatação').selectOption('strong');
    stage = 'limites coerentes da estrutura e da solicitação';
    for (let index = 3; index <= 17; index += 1) {
      await page.getByRole('button', { name: 'Adicionar parágrafo', exact: true }).press('Enter');
      await page.getByLabel('Texto do bloco ' + index + ' — trecho 1').fill('a'.repeat(540));
      if (index === 13) assert.equal(await page.getByRole('button', { name: 'Criar rascunho', exact: true }).isEnabled(), true);
    }
    const structureBudget = page.locator('[data-ntc-draft-structure-budget]');
    const structureSize = Number(await structureBudget.getAttribute('data-ntc-draft-structure-budget'));
    const requestSize = Number(
      await page.locator('[data-ntc-draft-budget]').getAttribute('data-ntc-draft-budget'),
    );
    assert.ok(structureSize > DRAFT_STRUCTURE_MAX_BYTES && requestSize < DRAFT_REQUEST_MAX_BYTES);
    assert.ok((await structureBudget.textContent()).includes('Reduza os blocos ou categorias'));
    assert.equal(await page.getByRole('button', { name: 'Criar rascunho', exact: true }).isDisabled(), true);
    for (let index = 16; index >= 2; index -= 1) {
      await block(index).getByRole('button', { name: 'Remover bloco', exact: true }).click();
    }
    assert.equal(await page.getByRole('button', { name: 'Criar rascunho', exact: true }).isEnabled(), true);
    stage = 'identificador ocupado antes da primeira gravação';
    const duplicate = page.waitForResponse((result) => result.url() === origin + '/api/ntc/admin/drafts');
    await page.getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    assert.equal((await duplicate).status(), 409);
    await page.locator('[data-ntc-draft-suspended]').waitFor({ state: 'visible' });
    assert.equal(await page.getByLabel('Título do rascunho').count(), 0);
    await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
    await draftStatus.filter({ hasText: 'Identificador já utilizado.' }).waitFor();
    assert.equal(await page.getByLabel('Título do rascunho').inputValue(), 'Rascunho no navegador');
    assert.equal(await page.getByLabel('Resumo do rascunho').inputValue(), literalMarkup);
    assert.equal(await page.getByLabel('Texto do bloco 1 — trecho 1').inputValue(), 'Parágrafo visual');
    assert.equal(await page.getByRole('button', { name: 'Abrir rascunho', exact: true }).count(), 0);
    await page.getByLabel('Identificador estável').fill('managed-ui-ci');
    stage = 'gravação e releitura do editor estruturado';
    const firstDraft = await (await draftAction('Criar rascunho', 201, 'Rascunho salvo.')).json();
    assert.equal(firstDraft.body[0].runs[0].format, 'strong');
    console.log('OK: editor persistiu a formatação escolhida após mover o bloco pelo teclado.');
    stage = 'seleção de imagem autorizada no navegador';
    const libraryResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    const libraryButton = page.getByRole('button', { name: 'Consultar imagens autorizadas' });
    await libraryButton.click();
    const libraryResult = await libraryResponse;
    assert.equal(libraryResult.status(), 200);
    assert.deepEqual((await libraryResult.json()).docs, [content.media]);
    const libraryTable = page.locator('[data-ntc-media-page]');
    await libraryTable.waitFor({ state: 'visible' });
    assert.equal(await libraryTable.locator('tbody tr').count(), 1);
    const useImage = 'Usar imagem ' + content.media.id;
    await libraryTable.getByRole('button', { name: useImage, exact: true }).click();
    assert.equal(await libraryTable.count(), 0);
    const imageBlock = block(2);
    assert.equal(await imageBlock.getByLabel('ID da mídia').inputValue(), String(content.media.id));
    assert.equal(await imageBlock.getByLabel('Texto alternativo').inputValue(), content.media.alt);
    stage = 'conflito real de gravação com outra sessão e reconciliação sem escrita';
    await page.getByLabel('Título do rascunho').fill('Título local em conflito');
    await useCookie(editor);
    const concurrent = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: {
        command: 'update',
        id: firstDraft.id,
        revision: firstDraft.revision,
        title: 'Revisão no navegador',
        summary: firstDraft.summary,
        body: [
          ...firstDraft.body,
          { blockType: 'image', media: content.media.id, alt: content.media.alt, caption: '' },
        ],
        categories: firstDraft.categories,
      },
    });
    assert.equal(concurrent.status(), 200);
    const concurrentDraft = await concurrent.json();
    await useCookie(author);
    const conflictResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Salvar revisão', exact: true }).click();
    assert.equal((await conflictResponse).status(), 409);
    await page.locator('[data-ntc-draft-suspended]').waitFor({ state: 'visible' });
    assert.equal(await page.getByLabel('Título do rascunho').count(), 0);
    await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
    const localConflict = page.locator('[data-ntc-local-conflict]');
    await localConflict.waitFor({ state: 'visible' });
    assert.match(await localConflict.innerText(), /Título local em conflito/);
    assert.match(await localConflict.innerText(), /Revisão no navegador/);
    assert.match(await localConflict.innerText(), /Rascunho no navegador/);
    await page.getByLabel('Usar edição local: Título', { exact: true }).check();
    await page.getByRole('button', { name: 'Aplicar escolhas ao formulário' }).click();
    await draftStatus.filter({ hasText: 'Escolhas aplicadas ao formulário.' }).waitFor();
    assert.equal(await page.getByLabel('Título do rascunho').inputValue(), 'Título local em conflito');
    assert.equal(await imageBlock.getByLabel('ID da mídia').inputValue(), String(content.media.id));
    const unchanged = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: { command: 'get', slug: firstDraft.slug },
    });
    assert.equal(unchanged.status(), 200);
    assert.deepEqual(await unchanged.json(), concurrentDraft);
    await page.getByRole('button', { name: 'Limpar formulário' }).click();
    await page.getByLabel('Identificador estável').fill('managed-ui-ci');
    await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
    assert.equal(await page.getByLabel('Título do rascunho').inputValue(), 'Revisão no navegador');
    assert.equal(
      await page.getByLabel('Texto do bloco 1 — trecho 1').inputValue(),
      'Parágrafo visual',
    );
    assert.equal(await page.getByLabel('Título do bloco 2').inputValue(), 'Seção visual');
    assert.equal(await imageBlock.getByLabel('ID da mídia').inputValue(), String(content.media.id));
    console.log('OK: biblioteca real no Chromium, seleção e relação persistida.');

    const titleField = page.getByLabel('Título do rascunho');
    const summaryField = page.getByLabel('Resumo do rascunho');
    stage = 'ocultação e revalidação do rascunho no navegador';
    async function visibility(hidden) {
      await page.evaluate((hide) => {
        if (hide) {
          Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        } else {
          delete document.visibilityState;
        }
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    }
    const suspendedDraft = page.locator('[data-ntc-draft-suspended]');
    await titleField.fill('Edição local sintética preservada');
    await visibility(true);
    await suspendedDraft.waitFor({ state: 'visible' });
    assert.equal(await titleField.count(), 0);
    assert.equal(await page.locator('[data-ntc-draft-block]').count(), 0);
    await visibility(false);
    await draftStatus.filter({ hasText: 'Sessão revalidada.' }).waitFor({ state: 'visible' });
    assert.equal(await titleField.inputValue(), 'Edição local sintética preservada');
    await visibility(true);
    await suspendedDraft.waitFor({ state: 'visible' });
    await useCookie(editor);
    await visibility(false);
    await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor({ state: 'visible' });
    assert.equal(await titleField.inputValue(), '');
    assert.equal(await page.getByLabel('Identificador estável').inputValue(), '');
    await useCookie(author);
    await page.getByLabel('Identificador estável').fill('managed-ui-ci');
    await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
    assert.equal(await titleField.inputValue(), 'Revisão no navegador');
    console.log('OK: ciclo de visibilidade sintético no Chromium, revalidação e descarte em outra conta.');
    stage = 'editor responsivo e navegação por teclado';
    const form = page.locator('#ntc-draft-heading').locator('..').locator('form');
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(
          await page.evaluate(
            (scheme) => matchMedia('(prefers-color-scheme: ' + scheme + ')').matches,
            colorScheme,
          ),
        );
        assert.ok(await form.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
        await titleField.press('Tab');
        assert.ok(await focused(summaryField));
        assert.ok(
          await summaryField.evaluate((element) => {
            const style = getComputedStyle(element);
            return (
              element.matches(':focus-visible') &&
              style.outlineStyle !== 'none' &&
              parseFloat(style.outlineWidth) >= 2
            );
          }),
        );
        await summaryField.press('Shift+Tab');
        assert.ok(await focused(titleField));
        assert.equal(await titleField.inputValue(), 'Revisão no navegador');
      }
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    console.log('OK: editor responsivo, foco visível e teclado em preferências clara e escura.');

    stage = 'prévia privada da revisão salva no navegador';
    await titleField.fill('Título ainda não gravado');
    const previewButton = page.getByRole('button', { name: 'Visualizar revisão salva' });
    const previewResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await previewButton.click();
    const previewResult = await previewResponse;
    assert.equal(previewResult.status(), 200);
    assert.match(previewResult.headers()['cache-control'], /private, no-store/i);
    const draftPreview = page.locator('[data-ntc-draft-preview]');
    await draftPreview.waitFor({ state: 'visible' });
    assert.equal(await draftPreview.locator('h3').innerText(), 'Revisão no navegador');
    assert.equal(await draftPreview.locator('h4').innerText(), 'Seção visual');
    assert.match(await draftPreview.innerText(), /Parágrafo visual/);
    assert.ok((await draftPreview.innerText()).includes(literalMarkup));
    assert.equal(await draftPreview.locator('img, script, iframe, a').count(), 0);
    assert.match(await draftPreview.locator('figure').innerText(), /Alternativa visual/);
    assert.equal(await titleField.inputValue(), 'Título ainda não gravado');
    assert.ok(
      await draftPreview.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    );
    await titleField.fill('Revisão no navegador');
    console.log('OK: prévia privada do snapshot salvo, HTML literal e edição preservada.');

    stage = 'histórico editorial no navegador';
    const historyResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Consultar histórico', exact: true }).click();
    assert.equal((await historyResponse).status(), 200);
    const historyTable = page.locator('[data-ntc-draft-history]');
    await historyTable.waitFor({ state: 'visible' });
    assert.equal(await draftPreview.count(), 0);
    assert.equal(await historyTable.locator('tbody tr').count(), 2);
    assert.match(await historyTable.innerText(), /Revisão no navegador/);
    assert.match(await historyTable.innerText(), /Rascunho no navegador/);
    assert.equal(await titleField.inputValue(), 'Revisão no navegador');

    stage = 'comparação de revisões no navegador';
    await titleField.fill('Edição ainda não gravada');
    const comparisonResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await historyTable.getByRole('button', { name: /Comparar revisão/ }).click();
    const compared = await comparisonResponse;
    assert.equal(compared.status(), 200);
    const savedVersions = await compared.json();
    const comparisonTable = page.locator('[data-ntc-draft-comparison]');
    await comparisonTable.waitFor({ state: 'visible' });
    assert.match(await comparisonTable.innerText(), /Revisão no navegador/);
    assert.match(await comparisonTable.innerText(), /Rascunho no navegador/);
    assert.match(await comparisonTable.innerText(), /Parágrafo visual/);
    assert.match(await comparisonTable.innerText(), /Alterado/);
    assert.equal(await titleField.inputValue(), 'Edição ainda não gravada');

    stage = 'restauração confirmada no navegador';
    const restoreButton = page.getByRole('button', { name: 'Restaurar como nova revisão' });
    const confirmRestore = page.getByRole('checkbox', {
      name: 'Confirmo a restauração como nova revisão.',
    });
    assert.equal(await restoreButton.isDisabled(), true);
    assert.equal(await confirmRestore.isDisabled(), true);
    await titleField.fill('Revisão no navegador');
    assert.equal(await restoreButton.isDisabled(), true);
    await confirmRestore.check();
    const restoreResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await restoreButton.click();
    const restoredResponse = await restoreResponse;
    assert.equal(restoredResponse.status(), 200);
    const restored = await restoredResponse.json();
    assert.ok(restored.revision > savedVersions.current.revision);
    assert.deepEqual(restored, { ...savedVersions.previous, revision: restored.revision });
    await page.getByText('Versão restaurada como nova revisão de rascunho.').waitFor();
    assert.equal(await titleField.inputValue(), 'Rascunho no navegador');
    await page.getByRole('button', { name: 'Consultar histórico', exact: true }).click();
    await historyTable.waitFor({ state: 'visible' });
    assert.equal(await historyTable.locator('tbody tr').count(), 3);
    const previousButton = 'Comparar revisão ' + savedVersions.current.revision;
    await historyTable.getByRole('button', { name: previousButton, exact: true }).click();
    await comparisonTable.waitFor({ state: 'visible' });
    console.log('OK: restauração confirmada no Chromium com nova revisão.');

    stage = 'recusa de escrita sem sessão';
    await useCookie(null);
    await draftAction('Salvar revisão', 401, 'Operação não confirmada.');
    assert.equal(await page.getByLabel('Título do rascunho').inputValue(), '');
    assert.equal(await historyTable.count(), 0);
    assert.equal(await comparisonTable.count(), 0);
    console.log('OK: comparação real de revisões e preservação da edição não gravada.');
    console.log('OK: histórico editorial real no Chromium e limpeza após recusa.');
    console.log('OK: criação e revisão de rascunho pelo Chromium; sessão ausente recusada.');
    console.log('OK: editor estruturado, reordenação e releitura reais no Chromium.');
    console.log('OK: foco por teclado e orçamento UTF-8 da solicitação de gravação.');

    stage = 'submissão editorial confirmada no navegador';
    await useCookie(author);
    await page.getByLabel('Identificador estável').fill('managed-ui-ci');
    await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
    const submitButton = page.getByRole('button', { name: 'Enviar para revisão' });
    const confirmSubmit = page.getByRole('checkbox', {
      name: 'Confirmo a submissão da revisão salva.',
    });
    await titleField.fill('Edição não gravada');
    assert.equal(await submitButton.isDisabled(), true);
    assert.equal(await confirmSubmit.isDisabled(), true);
    await titleField.fill('Rascunho no navegador');
    assert.equal(await submitButton.isDisabled(), true);
    await confirmSubmit.check();
    const submittedResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await submitButton.click();
    const submission = await submittedResponse;
    assert.equal(submission.status(), 200);
    const pendingReview = { ...restored, reviewState: 'submitted', reviewRound: 1 };
    assert.deepEqual(await submission.json(), pendingReview);
    await page.getByText('Aguardando revisão editorial.', { exact: true }).waitFor();
    const approveButton = page.getByRole('button', { name: 'Aprovar revisão', exact: true });
    const rejectButton = page.getByRole('button', { name: 'Rejeitar revisão', exact: true });
    assert.equal(await approveButton.count(), 0);
    assert.equal(await rejectButton.count(), 0);
    assert.equal(await libraryButton.count(), 0);
    assert.equal(await titleField.isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Salvar revisão' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Consultar histórico', exact: true }).click();
    await historyTable.waitFor({ state: 'visible' });
    assert.equal(await historyTable.locator('tbody tr').count(), 3);
    await historyTable.getByRole('button', { name: previousButton, exact: true }).click();
    await comparisonTable.waitFor({ state: 'visible' });
    assert.equal(await restoreButton.isDisabled(), true);
    await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
    assert.equal(await comparisonTable.count(), 0);
    console.log('OK: submissão real no Chromium e bloqueio de edição e restauração.');

    stage = 'decisão editorial por revisor no navegador';
    await useCookie(editor);
    await page.getByLabel('Identificador estável').fill('managed-ui-ci');
    await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
    assert.equal(await approveButton.isDisabled(), true);
    assert.equal(await rejectButton.isDisabled(), true);
    const confirmDecision = page.getByRole('checkbox', {
      name: 'Confirmo a decisão sobre a revisão submetida.',
    });
    await confirmDecision.check();
    const decisionResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await approveButton.click();
    const decision = await decisionResponse;
    assert.equal(decision.status(), 200);
    assert.deepEqual(await decision.json(), {
      id: restored.id,
      revision: restored.revision,
      reviewState: 'approved',
      reviewRound: 1,
    });
    await page.getByText('Revisão aprovada. Abra novamente para consultar.').waitFor();
    await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
    await page.getByText('Revisão aprovada. Verifique a publicação controlada.').waitFor();
    // A restauração anterior removeu a imagem adicionada na segunda versão.
    assert.equal(
      restored.body.some((item) => item.blockType === 'image'),
      false,
    );
    const restoredPublication = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: { command: 'publish-check', slug: 'managed-ui-ci' },
    });
    assert.equal(restoredPublication.status(), 200);
    assert.equal(await titleField.isDisabled(), true);
    assert.equal(await approveButton.count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Enviar para revisão' }).count(), 0);
    const approvedPreviewResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await previewButton.click();
    assert.equal((await approvedPreviewResponse).status(), 200);
    await draftPreview.waitFor({ state: 'visible' });
    await useCookie(null);
    const deniedPreviewResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await previewButton.click();
    assert.equal((await deniedPreviewResponse).status(), 401);
    await page.getByText('Operação não confirmada.', { exact: false }).waitFor();
    assert.equal(await draftPreview.count(), 0);
    assert.equal(await titleField.inputValue(), '');
    await useCookie(editor);
    await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
    console.log('OK: decisão real no Chromium, autorização e revisão aprovada congelada.');

    stage = 'upload privado de imagem pelo Chromium';
    const uploadPath = origin + '/api/ntc/admin/media/upload';
    const uploadTitle = page.getByLabel('Título da imagem privada');
    const uploadAlt = page.getByLabel('Texto alternativo da imagem privada');
    const uploadFile = page.getByLabel('Arquivo de imagem privada');
    const uploadButton = page.getByRole('button', { name: 'Enviar para armazenamento privado' });
    const uploadStatus = page.locator('[data-ntc-media-upload-status]');
    const receipt = page.locator('[data-ntc-media-receipt]');
    const imageBytes = await sharp({
      create: { width: 3, height: 2, channels: 3, background: '#567890' },
    })
      .png()
      .toBuffer();
    async function fillUpload() {
      await uploadTitle.fill('Imagem privada do navegador');
      await uploadAlt.fill('Alternativa sintética');
      await uploadFile.setInputFiles({
        name: 'synthetic.png',
        mimeType: 'image/png',
        buffer: imageBytes,
      });
    }
    await fillUpload();
    const uploadResponse = page.waitForResponse((result) => result.url() === uploadPath);
    await uploadButton.click();
    const uploaded = await uploadResponse;
    assert.equal(uploaded.status(), 201);
    const savedImage = await uploaded.json();
    assert.equal(savedImage.status, 'published');
    assert.equal(savedImage.rights, 'authorized');
    await uploadStatus.filter({ hasText: 'Imagem privada armazenada.' }).waitFor();
    assert.match(await receipt.innerText(), /disponível para utilização editorial/);
    assert.equal(await uploadFile.inputValue(), '');
    assert.equal(await uploadTitle.inputValue(), '');

    stage = 'comprovante inválido de upload privado';
    await page.route(
      uploadPath,
      (route) => route.fulfill({ status: 201, json: { ...savedImage, sha256: [savedImage.sha256] } }),
      { times: 1 },
    );
    await fillUpload();
    const invalidReceipt = page.waitForResponse((result) => result.url() === uploadPath);
    await uploadButton.click();
    assert.equal((await invalidReceipt).status(), 201);
    await uploadStatus.filter({ hasText: 'Envio não confirmado.' }).waitFor();
    assert.equal(await receipt.count(), 0);
    assert.equal(await uploadFile.inputValue(), '');
    assert.equal(await uploadTitle.inputValue(), '');
    console.log('OK: formulário recusou comprovante de upload com digest de tipo inválido.');

    stage = 'upload privado sem sessão';
    await useCookie(null);
    await fillUpload();
    const deniedUpload = page.waitForResponse((result) => result.url() === uploadPath);
    await uploadButton.click();
    assert.equal((await deniedUpload).status(), 401);
    await uploadStatus.filter({ hasText: 'Envio não confirmado.' }).waitFor();
    assert.equal(await receipt.count(), 0);
    assert.equal(await uploadFile.inputValue(), '');
    console.log(
      'OK: upload privado real no Chromium, disponibilidade imediata e limpeza após recusa.',
    );

    stage = 'decisão de direitos de mídia pelo Chromium';
    const rightsPath = origin + '/api/ntc/admin/media/rights';
    const rightsId = page.getByLabel('ID da mídia');
    const rightsRecord = page.locator('[data-ntc-media-rights-record]');
    const rightsStatus = page.locator('[data-ntc-media-rights-status]');
    async function inspectRights(expected) {
      await rightsId.fill(String(savedImage.id));
      const response = page.waitForResponse((result) => result.url() === rightsPath);
      await page.getByRole('button', { name: 'Consultar imagem' }).click();
      const result = await response;
      assert.equal(result.status(), expected);
      if (expected === 200) await rightsRecord.waitFor({ state: 'visible' });
      return result;
    }
    await useCookie(editor);
    await inspectRights(200);
    assert.match(await rightsRecord.innerText(), /Disponível na biblioteca/);
    assert.equal(await page.getByRole('button', { name: 'Retirar da biblioteca' }).count(), 1);
    await useCookie(author);
    await inspectRights(404);
    await rightsStatus.filter({ hasText: 'Alteração de mídia não confirmada.' }).waitFor();
    assert.equal(await rightsRecord.count(), 0);
    await useCookie(administrator);
    const inspectedRights = await (await inspectRights(200)).json();
    assert.ok((await rightsRecord.innerText()).includes(savedImage.sha256));

    stage = 'resposta inconsistente à retirada de mídia';
    await page.route(
      rightsPath,
      (route) => route.fulfill({ json: { ...inspectedRights, rights: 'restricted' } }),
      { times: 1 },
    );
    await page.getByLabel('Confirmo a alteração da disponibilidade desta imagem.').check();
    const inconsistentDecision = page.waitForResponse((result) => result.url() === rightsPath);
    await page.getByRole('button', { name: 'Retirar da biblioteca', exact: true }).click();
    assert.equal((await inconsistentDecision).status(), 200);
    await rightsStatus.filter({ hasText: 'Alteração de mídia não confirmada.' }).waitFor();
    assert.equal(await rightsRecord.count(), 0);
    assert.equal(await rightsId.inputValue(), '');
    await inspectRights(200);
    assert.match(await rightsRecord.innerText(), /Disponível na biblioteca/);
    console.log('OK: painel recusou decisão com rodada inconsistente e recuperou a consulta de mídia.');

    async function decideRights(name, expected) {
      const button = page.getByRole('button', { name, exact: true });
      assert.equal(await button.isDisabled(), true);
      await page.getByLabel('Confirmo a alteração da disponibilidade desta imagem.').check();
      const response = page.waitForResponse((result) => result.url() === rightsPath);
      await button.click();
      const result = await response;
      assert.equal(result.status(), 200);
      assert.equal((await result.json()).rights, expected);
      await rightsStatus.filter({ hasText: 'Disponibilidade atualizada.' }).waitFor();
    }
    await useCookie(editor);
    const recoverySlug = 'managed-browser-recovery-ci';
    const recoveryHeading = { blockType: 'heading', text: 'Texto preservado', level: 'h2' };
    const recoveryImage = {
      blockType: 'image',
      media: savedImage.id,
      alt: 'Alternativa',
      caption: '',
    };
    const recoveryDraft = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: {
        command: 'create',
        slug: recoverySlug,
        kind: 'page',
        title: 'Recuperação de imagem',
        summary: '',
        body: [recoveryHeading, recoveryImage],
        categories: [],
      },
    });
    assert.equal(recoveryDraft.status(), 201);
    const recoveryOriginal = await recoveryDraft.json();
    await useCookie(administrator);
    await decideRights('Retirar da biblioteca', 'restricted');
    stage = 'recuperação de imagem bloqueada no Chromium';
    await useCookie(editor);
    await page.getByLabel('Identificador estável').fill(recoverySlug);
    const checkResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Verificar referências bloqueadas' }).click();
    assert.equal((await checkResponse).status(), 200);
    const recoveryPlan = page.locator('[data-ntc-repair-plan]');
    await recoveryPlan.waitFor({ state: 'visible' });
    assert.match(await recoveryPlan.innerText(), /indisponíveis: 2\./);
    const recoverButton = page.getByRole('button', { name: 'Recuperar como nova revisão' });
    assert.equal(await recoverButton.isDisabled(), true);
    await page.getByLabel('Confirmo a remoção das referências indisponíveis.').check();
    const repairResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await recoverButton.click();
    const recovered = await repairResponse;
    assert.equal(recovered.status(), 200);
    const recoveryResult = await recovered.json();
    assert.ok(recoveryResult.revision > recoveryOriginal.revision);
    assert.deepEqual(recoveryResult.body, [recoveryHeading]);
    assert.equal(recoveryResult.reviewState, 'editing');
    await draftStatus.filter({ hasText: 'Rascunho recuperado.' }).waitFor();
    assert.equal(await recoveryPlan.count(), 0);
    assert.equal(await page.getByLabel('Título do bloco 1').inputValue(), 'Texto preservado');
    await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
    console.log('OK: recuperação de imagem bloqueada no Chromium, texto preservado.');
    // O proprietário editor pode restaurar a disponibilidade, sem outro aprovador.
    await inspectRights(200);
    await decideRights('Restaurar na biblioteca', 'authorized');
    stage = 'publicação controlada pelo Chromium';
    const publicationTarget = { id: recoveryResult.id, revision: recoveryResult.revision };
    const submittedRecovery = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: { command: 'submit', ...publicationTarget, round: recoveryResult.reviewRound },
    });
    assert.equal(submittedRecovery.status(), 200);
    const submittedBody = await submittedRecovery.json();
    await useCookie(administrator);
    const approvedRecovery = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: {
        command: 'decide',
        ...publicationTarget,
        round: submittedBody.reviewRound,
        decision: 'approve',
      },
    });
    assert.equal(approvedRecovery.status(), 200);
    await page.getByLabel('Identificador estável').fill(recoverySlug);
    const returnResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Verificar devolução à edição' }).click();
    assert.equal((await returnResponse).status(), 200);
    const returnPlan = page.locator('[data-ntc-return-plan]');
    await returnPlan.waitFor({ state: 'visible' });
    const returnButton = page.getByRole('button', { name: 'Devolver para edição' });
    assert.equal(await returnButton.isDisabled(), true);
    await page.getByLabel('Confirmo a devolução da revisão aprovada.').check();
    const returnedResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await returnButton.click();
    assert.equal((await returnedResponse).status(), 200);
    await draftStatus.filter({ hasText: 'Aprovação devolvida.' }).waitFor();
    assert.equal(await returnPlan.count(), 0);
    await useCookie(editor);
    const submittedAgain = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: { command: 'submit', ...publicationTarget, round: submittedBody.reviewRound },
    });
    assert.equal(submittedAgain.status(), 200);
    const submittedAgainBody = await submittedAgain.json();
    await useCookie(administrator);
    const approvedAgain = await context.request.post(origin + '/api/ntc/admin/drafts', {
      headers: { Origin: origin },
      data: {
        command: 'decide',
        ...publicationTarget,
        round: submittedAgainBody.reviewRound,
        decision: 'approve',
      },
    });
    assert.equal(approvedAgain.status(), 200);
    await page.getByLabel('Identificador estável').fill(recoverySlug);
    await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
    const planResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Verificar publicação controlada' }).click();
    assert.equal((await planResponse).status(), 200);
    const publishPlan = page.locator('[data-ntc-publish-plan]');
    await publishPlan.waitFor({ state: 'visible' });
    const publishButton = page.getByRole('button', { name: 'Publicar revisão aprovada' });
    assert.equal(await publishButton.isDisabled(), true);
    await page.getByLabel('Confirmo a publicação experimental desta revisão.').check();
    const publishResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await publishButton.click();
    const publishedRecovery = await publishResponse;
    assert.equal(publishedRecovery.status(), 200);
    const publishedBody = await publishedRecovery.json();
    assert.ok(publishedBody.publishedRevision > recoveryResult.revision);
    const publicationReceipt = page.locator('[data-ntc-publication-receipt]');
    await publicationReceipt.waitFor({ state: 'visible' });
    assert.ok((await publicationReceipt.innerText()).includes(recoverySlug));
    await useCookie(editor);
    const receiptResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Consultar recibo de publicação' }).click();
    const verifiedReceipt = await receiptResponse;
    assert.equal(verifiedReceipt.status(), 200);
    assert.deepEqual(await verifiedReceipt.json(), publishedBody);
    await publicationReceipt.waitFor({ state: 'visible' });
    stage = 'histórico da publicação vigente e vínculo da consulta';
    const publicationHistory = page.locator('[data-ntc-publication-history]');
    const historyButton = page.getByRole('button', { name: 'Consultar histórico de publicações', exact: true });
    const historyQuery = async (button, expected) => {
      const pendingHistory = page.waitForResponse((result) =>
        result.url() === origin + '/api/ntc/admin/drafts' &&
        result.request().postDataJSON().command === 'publication-history');
      await button.click();
      const result = await pendingHistory;
      assert.equal(result.status(), expected);
      return result;
    };
    const currentHistory = await historyQuery(historyButton, 200);
    assert.match(currentHistory.request().headers()['x-ntc-draft-session'], /^[a-f0-9]{64}$/);
    assert.deepEqual(await currentHistory.json(), { id: publishedBody.id, docs: [
      { publishedRevision: publishedBody.publishedRevision, classification: 'verified', current: true },
    ], next: null });
    await publicationHistory.waitFor();
    assert.match(await publicationHistory.innerText(), /Verificada/);
    assert.match(await publicationHistory.innerText(), /Vigente/);
    assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Próxima página de publicações' }).isDisabled(), true);
    await useCookie(administrator);
    await historyQuery(page.getByRole('button', { name: 'Primeira página de publicações' }), 403);
    await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
    assert.equal(await publicationHistory.count(), 0);
    await useCookie(editor);
    await page.getByLabel('Identificador estável').fill(recoverySlug);
    const receiptAgain = page.waitForResponse((result) => result.url() === origin + '/api/ntc/admin/drafts');
    await page.getByRole('button', { name: 'Consultar recibo de publicação' }).click();
    assert.equal((await receiptAgain).status(), 200);
    await publicationReceipt.waitFor();
    await useCookie(null);
    const deniedReceipt = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Consultar recibo de publicação' }).click();
    assert.equal((await deniedReceipt).status(), 401);
    await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
    assert.equal(await publicationReceipt.count(), 0);
    console.log('OK: publicação experimental no Chromium, confirmação e recibo privado.');
    stage = 'retirada de publicação pelo Chromium';
    await useCookie(administrator);
    await page.getByLabel('Identificador estável').fill(recoverySlug);
    const withdrawalResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await page.getByRole('button', { name: 'Verificar retirada de publicação' }).click();
    assert.equal((await withdrawalResponse).status(), 200);
    const withdrawalPlan = page.locator('[data-ntc-withdraw-plan]');
    await withdrawalPlan.waitFor({ state: 'visible' });
    const withdrawButton = page.getByRole('button', { name: 'Retirar publicação', exact: true });
    assert.equal(await withdrawButton.isDisabled(), true);
    await page.getByLabel('Confirmo a retirada desta publicação.').check();
    const withdrawnResponse = page.waitForResponse(
      (result) => result.url() === origin + '/api/ntc/admin/drafts',
    );
    await withdrawButton.click();
    const withdrawal = await withdrawnResponse;
    assert.equal(withdrawal.status(), 200);
    const withdrawnBody = await withdrawal.json();
    assert.ok(withdrawnBody.revision > publishedBody.publishedRevision);
    await draftStatus.filter({ hasText: 'Publicação retirada.' }).waitFor();
    assert.equal(await withdrawalPlan.count(), 0);
    await useCookie(editor);
    await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
    assert.equal(await page.getByLabel('Título do bloco 1').inputValue(), 'Texto preservado');
    assert.equal(await page.getByRole('button', { name: 'Enviar para revisão' }).count(), 1);
    stage = 'falha de gravação antes do envio e após commit';
    const writePath = origin + '/api/ntc/admin/drafts';
    const readRecovery = async () => {
      const result = await context.request.post(writePath, {
        headers: { Origin: origin },
        data: { command: 'get', slug: recoverySlug },
      });
      assert.equal(result.status(), 200);
      return result.json();
    };
    const beforeFailure = await readRecovery();
    stage = 'paginação real e estados negativos do histórico no Chromium';
    assert.equal(typeof withPublicationHistoryFixture, 'function');
    await titleField.fill('Edição local durante consulta histórica');
    const nextPublicationPage = page.getByRole('button', { name: 'Próxima página de publicações', exact: true });
    const firstPublicationPage = page.getByRole('button', { name: 'Primeira página de publicações', exact: true });
    await withPublicationHistoryFixture(publishedBody.id, publishedBody.publishedRevision, async (ids, diverge) => {
      const first = await historyQuery(historyButton, 200);
      const expected = ids.map((publishedRevision) => ({ publishedRevision, classification: 'indeterminate', current: false }));
      assert.deepEqual(await first.json(), { id: publishedBody.id, docs: expected.slice(0, 5), next: ids[4] });
      await publicationHistory.waitFor();
      const rows = publicationHistory.locator('tbody tr');
      assert.equal(await rows.count(), 5);
      assert.equal(await publicationHistory.getByText('Indeterminada', { exact: true }).count(), 5);
      assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 0);
      assert.equal(await nextPublicationPage.isDisabled(), false);
      const second = await historyQuery(nextPublicationPage, 200);
      assert.deepEqual(second.request().postDataJSON(), { command: 'publication-history', id: publishedBody.id, before: ids[4] });
      assert.deepEqual(await second.json(), { id: publishedBody.id, docs: [
        expected[5], { publishedRevision: publishedBody.publishedRevision, classification: 'verified', current: false },
      ], next: null });
      await publicationHistory.getByText('Verificada', { exact: true }).waitFor();
      assert.equal(await rows.count(), 2);
      assert.equal(await nextPublicationPage.isDisabled(), true);
      assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 1);
      await diverge();
      await historyQuery(firstPublicationPage, 200);
      await publicationHistory.getByText('Indeterminada', { exact: true }).first().waitFor();
      await historyQuery(nextPublicationPage, 200);
      await publicationHistory.getByText('Inconsistente', { exact: true }).waitFor();
      assert.equal(await publicationHistory.getByRole('button', { name: /Comparar publicação/ }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Restaurar como nova revisão' }).count(), 0);
      assert.equal(await titleField.inputValue(), 'Edição local durante consulta histórica');
    });
    assert.deepEqual(await readRecovery(), beforeFailure);
    console.log('OK: duas páginas reais no Chromium, cursor, versões órfãs e divergência sem ação de restauração.');
    stage = 'histórico retirado, comparação sem escrita e ocultação';
    await titleField.fill('Edição local durante consulta histórica');
    const historical = await historyQuery(historyButton, 200);
    assert.deepEqual(await historical.json(), { id: publishedBody.id, docs: [
      { publishedRevision: publishedBody.publishedRevision, classification: 'verified', current: false },
    ], next: null });
    await publicationHistory.waitFor();
    assert.match(await publicationHistory.innerText(), /Anterior/);
    assert.equal(await titleField.inputValue(), 'Edição local durante consulta histórica');
    await publicationHistory.getByRole('button', { name: 'Comparar publicação ' + publishedBody.publishedRevision }).click();
    await page.locator('[data-ntc-draft-comparison]').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Restaurar como nova revisão' }).isDisabled(), true);
    assert.deepEqual(await readRecovery(), beforeFailure);
    await historyQuery(historyButton, 200);
    await publicationHistory.waitFor();
    await visibility(true);
    await suspendedDraft.waitFor();
    assert.equal(await publicationHistory.count(), 0);
    await visibility(false);
    await draftStatus.filter({ hasText: 'Sessão revalidada.' }).waitFor();
    assert.equal(await publicationHistory.count(), 0);
    assert.equal(await titleField.inputValue(), 'Edição local durante consulta histórica');
    await titleField.fill(beforeFailure.title);
    console.log('OK: histórico de publicações no Chromium, vínculo, comparação sem escrita e ocultação.');
    stage = 'falha de gravação antes do envio e após commit';
    const localAfterFailure = 'Edição sintética com resposta perdida';
    await titleField.fill(localAfterFailure);
    const dropBefore = (route) => route.abort('failed');
    await page.route(writePath, dropBefore);
    try {
      await page.getByRole('button', { name: 'Salvar revisão', exact: true }).click();
      await suspendedDraft.filter({ hasText: 'Não foi possível revalidar.' }).waitFor();
      assert.equal(await titleField.count(), 0);
    } finally {
      await page.unroute(writePath, dropBefore);
    }
    assert.deepEqual(await readRecovery(), beforeFailure);
    await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
    await draftStatus.filter({ hasText: 'Sessão revalidada.' }).waitFor();
    assert.equal(await titleField.inputValue(), localAfterFailure);

    let committed = null;
    let writeAttempts = 0;
    const dropAfter = async (route) => {
      writeAttempts += 1;
      const result = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      if (result.status() === 200) committed = await result.json();
      await route.abort('failed');
    };
    await page.route(writePath, dropAfter);
    try {
      await page.getByRole('button', { name: 'Salvar revisão', exact: true }).click();
      await suspendedDraft.filter({ hasText: 'Não foi possível revalidar.' }).waitFor();
      assert.equal(await titleField.count(), 0);
      assert.equal(writeAttempts, 1);
      assert.ok(committed && committed.revision > beforeFailure.revision);
      assert.equal(committed.title, localAfterFailure);
    } finally {
      await page.unroute(writePath, dropAfter);
    }
    assert.deepEqual(await readRecovery(), committed);
    await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
    await page.locator('[data-ntc-local-conflict]').waitFor({ state: 'visible' });
    assert.match(await page.locator('[data-ntc-local-conflict]').innerText(), /Edição sintética com resposta perdida/);
    await page.getByRole('button', { name: 'Aplicar escolhas ao formulário' }).click();
    await draftStatus.filter({ hasText: 'Escolhas aplicadas ao formulário.' }).waitFor();
    assert.equal(await titleField.inputValue(), localAfterFailure);
    assert.deepEqual(await readRecovery(), committed);
    await page.getByRole('button', { name: 'Limpar formulário', exact: true }).click();
    console.log('OK: gravação não enviada e resposta perdida após commit, sem repetição automática.');
    console.log('OK: retirada no Chromium, confirmação e reabertura do rascunho.');
    await useCookie(null);
    await inspectRights(401);
    await rightsStatus.filter({ hasText: 'Alteração de mídia não confirmada.' }).waitFor();
    assert.equal(await rightsRecord.count(), 0);
    console.log('OK: disponibilidade de mídia no Chromium, retirada e restauração manual.');

    stage = 'revogação limpa registros renderizados';
    await useCookie(null);
    await readRecords(401);
    assert.equal(await page.locator('[data-ntc-record]').count(), 0);
    await useCookie(author);
    stage = 'rotas operacionais do painel continuam fechadas';
    for (const path of [
      '/ntc-native-admin/collections/users',
      '/ntc-native-admin/collections/entries',
      '/ntc-native-admin/account',
      '/api/entries',
      '/api/users/me',
      '/api/users',
      '/api/graphql',
    ]) {
      const denied = await context.request.get(origin + path, {
        headers: { Origin: origin },
      });
      assert.equal(denied.status(), 404);
    }
    stage = 'novo rascunho, rede indisponível e retomada vinculada';
    await useCookie(administrator);
    await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
    await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
    const localTitle = 'Edição privada sintética antes de gravar';
    await titleField.fill(localTitle);
    await page.getByLabel('Identificador estável').fill('managed-unsaved-ci');
    await visibility(true);
    await suspendedDraft.waitFor({ state: 'visible' });
    assert.equal(await titleField.count(), 0);
    const draftsPath = origin + '/api/ntc/admin/drafts';
    const unavailable = (route) => route.abort('failed');
    await page.route(draftsPath, unavailable);
    try {
      await visibility(false);
      await suspendedDraft.filter({ hasText: 'Não foi possível revalidar.' }).waitFor();
      assert.equal(await titleField.count(), 0);
      assert.equal(await page.getByText(localTitle, { exact: true }).count(), 0);
    } finally {
      await page.unroute(draftsPath, unavailable);
    }
    await page.getByRole('button', { name: 'Revalidar sessão editorial' }).click();
    await draftStatus.filter({ hasText: 'Novo rascunho preservado.' }).waitFor();
    assert.equal(await titleField.inputValue(), localTitle);
    assert.equal(await page.getByLabel('Identificador estável').inputValue(), 'managed-unsaved-ci');

    stage = 'sessão MFA distinta da mesma conta não recupera edição';
    assert.ok(administratorOther && administratorOther !== administrator);
    const check = async () => context.request.post(draftsPath, {
      headers: { Origin: origin },
      data: { command: 'session-check' },
    });
    const primary = await check();
    assert.equal(primary.status(), 200);
    await visibility(true);
    await suspendedDraft.waitFor({ state: 'visible' });
    await useCookie(administratorOther);
    const secondary = await check();
    assert.equal(secondary.status(), 200);
    assert.ok((await primary.json()).binding !== (await secondary.json()).binding);
    const wrongSession = page.waitForResponse((result) => result.url() === draftsPath);
    await visibility(false);
    assert.equal((await wrongSession).status(), 403);
    await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
    assert.equal(await titleField.inputValue(), '');
    assert.equal(await page.getByLabel('Identificador estável').inputValue(), '');

    stage = 'logout real descarta novo rascunho oculto';
    await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
    await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
    await titleField.fill('Edição sintética antes do logout');
    await visibility(true);
    await suspendedDraft.waitFor({ state: 'visible' });
    const logout = await context.request.post(origin + '/api/users/logout', {
      headers: { Origin: origin },
      data: {},
    });
    assert.equal(logout.status(), 200);
    // Reapresentar o cookie antigo, não apenas remover o cookie do navegador.
    await useCookie(administratorOther);
    const revokedSession = page.waitForResponse((result) => result.url() === draftsPath);
    await visibility(false);
    assert.equal((await revokedSession).status(), 401);
    await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
    assert.equal(await titleField.inputValue(), '');
    await useCookie(administrator);
    assert.equal((await check()).status(), 200);
    console.log('OK: rascunho novo, falha de rede, sessão distinta da mesma conta e logout real.');

    stage = 'histórico real não reapresenta edição privada anterior';
    await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
    await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
    await titleField.fill('Edição sintética antes do histórico');
    await page.goto(preview);
    await page.goBack();
    await page.waitForURL(nativeAdmin);
    await page.locator('[data-ntc-native-dashboard]').waitFor({ state: 'visible' });
    assert.equal(await titleField.inputValue(), '');
    assert.equal(await titleField.isDisabled(), true);
    console.log('OK: navegação real e retorno pelo histórico sem recuperar edição local.');

    stage = 'expiração real por inatividade durante edição privada';
    assert.ok(expiryCookie && typeof expireEditorialSession === 'function');
    await useCookie(expiryCookie);
    await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
    await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
    await titleField.fill('Edição sintética antes da expiração');
    await visibility(true);
    await suspendedDraft.waitFor({ state: 'visible' });
    await expireEditorialSession();
    const expired = page.waitForResponse((result) => result.url() === draftsPath);
    await visibility(false);
    assert.equal((await expired).status(), 403);
    await draftStatus.filter({ hasText: 'Operação não confirmada.' }).waitFor();
    assert.equal(await titleField.inputValue(), '');
    assert.equal(await titleField.isDisabled(), true);
    assert.equal((await check()).status(), 401);
    console.log('OK: sessão expirada por inatividade no banco, conteúdo descartado no Chromium.');

    stage = 'painel nativo após remover sessão';
    await useCookie(null);
    await page.goto(nativeAdmin);
    await page.waitForURL(preview);
    assert.equal(await page.locator('[data-ntc-native-dashboard]').count(), 0);
    console.log('OK: dashboard nativo Payload autorizado por MFA, três papéis e recusas.');

    if (review) {
      stage = 'avaliação visual local';
      await page.setViewportSize({ width: 1280, height: 900 });
      await useCookie(administrator);
      await page.goto(nativeAdmin);
      await page.locator('[data-ntc-native-dashboard]').waitFor({ state: 'visible' });
      await refresh(200);
      assert.equal(await items.count(), 11);
      await readRecords(200);
      assert.equal(await page.locator('[data-ntc-record]').count(), 5);
      await page.getByLabel('Identificador estável').fill('managed-ui-ci');
      await draftAction('Abrir rascunho', 200, 'Rascunho aberto.');
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        console.log('Interface real aberta no Chromium local com MFA da fixture.');
        await terminal.question('Pressione Enter para concluir a avaliação (limite de 5 min). ', {
          signal: AbortSignal.timeout(300000),
        });
      } catch (error) {
        if (error?.name !== 'AbortError') throw error;
      } finally {
        terminal.close();
      }
    }
  } catch {
    // Não imprimir detalhes do browser, corpo, cookies, traces ou credenciais.
    console.error('Falha na navegação administrativa no Chromium: ' + stage);
    throw new Error('Falha na navegação administrativa no Chromium: ' + stage);
  } finally {
    await browser.close();
  }
}
