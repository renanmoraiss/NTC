import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { isLocalPersistenceAllowed } from './environment.mts';
import { DRAFT_STRUCTURE_MAX_BYTES, DRAFT_REQUEST_MAX_BYTES } from './native-draft-structure-contract.mts';

import {
  installNativeNavigationTransport,
  nativeNavigationOrigin,
} from './cms-native-navigation-transport.mts';
import { createNativeNavigationActions } from './cms-native-navigation-actions.mts';
import {
  createNativeMediaRightsActions,
} from './cms-native-navigation-rights.mts';
import {
  createEditorialVisibility,
  createRecoveryReader,
  verifyInterruptedEditorialWrites,
  verifyEditorialSessionRecovery,
} from './cms-native-navigation-recovery.mts';
import { verifyNativePrivateUpload } from './cms-native-navigation-upload.mts';
import { verifyNativeNavigationAccess } from './cms-native-navigation-access.mts';
import { verifyInitialEditorialDraft } from './cms-native-navigation-editor.mts';
import { verifyEditorialRevisions } from './cms-native-navigation-revisions.mts';
import { verifyEditorialReview } from './cms-native-navigation-review.mts';
import { verifyRecoveredPublication } from './cms-native-navigation-publication.mts';
import { verifyCurrentPublicationAndWithdrawal, verifyHistoricalPublication } from './cms-native-navigation-history.mts';

const origin = nativeNavigationOrigin;
const preview = origin + '/ntc-admin-preview';
const nativeAdmin = origin + '/ntc-native-admin';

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
    const useCookie = await installNativeNavigationTransport(context);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(60000);

    const { refresh, readRecords, draftAction } = createNativeNavigationActions(page);

    await verifyNativeNavigationAccess(
      page,
      { password, administrator, editor, author, content },
      { useCookie, refresh, readRecords, setStage: (value) => { stage = value; } },
    );
    const items = page.locator('[data-collection]');
    const visibility = createEditorialVisibility(page);
    const literalMarkup = await verifyInitialEditorialDraft(
      page,
      { media: content.media, editor, author, limits: { structure: DRAFT_STRUCTURE_MAX_BYTES, request: DRAFT_REQUEST_MAX_BYTES } },
      {
        useCookie,
        draftAction,
        visibility,
        setStage: (value) => { stage = value; },
        post: (data) => context.request.post(origin + '/api/ntc/admin/drafts', {
          headers: { Origin: origin },
          data,
        }),
      },
    );

    const { previousButton, restored } =
      await verifyEditorialRevisions(page, literalMarkup, {
        useCookie,
        draftAction,
        setStage: (value) => { stage = value; },
      });

    await verifyEditorialReview(
      page,
      { author, editor, previousButton, restored },
      {
        useCookie,
        draftAction,
        setStage: (value) => { stage = value; },
        checkPublication: () => context.request.post(origin + '/api/ntc/admin/drafts', {
          headers: { Origin: origin },
          data: { command: 'publish-check', slug: 'managed-ui-ci' },
        }),
      },
    );

    stage = 'upload privado de imagem pelo Chromium';
    const imageBytes = await sharp({
      create: { width: 3, height: 2, channels: 3, background: '#567890' },
    })
      .png()
      .toBuffer();
    const savedImage = await verifyNativePrivateUpload(page, useCookie, imageBytes);
    console.log(
      'OK: upload privado real no Chromium, disponibilidade imediata e limpeza após recusa.',
    );

    stage = 'decisão de direitos de mídia pelo Chromium';
    const { rightsRecord, rightsStatus, inspectRights, decideRights } =
      createNativeMediaRightsActions(page, savedImage.id);
    await useCookie(editor);
    await inspectRights(200);
    assert.match(await rightsRecord.innerText(), /Disponível na biblioteca/);
    assert.equal(await page.getByRole('button', { name: 'Retirar da biblioteca' }).count(), 1);
    await useCookie(author);
    await inspectRights(404);
    await rightsStatus.filter({ hasText: 'Alteração de mídia não confirmada.' }).waitFor();
    assert.equal(await rightsRecord.count(), 0);
    await useCookie(administrator);
    await inspectRights(200);
    assert.ok((await rightsRecord.innerText()).includes(savedImage.sha256));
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
    const { publishedBody } = await verifyRecoveredPublication(
      page,
      { editor, administrator, slug: recoverySlug, heading: recoveryHeading, original: recoveryOriginal },
      {
        useCookie,
        inspectRights,
        decideRights,
        draftAction,
        setStage: (value) => { stage = value; },
        post: (data) => context.request.post(origin + '/api/ntc/admin/drafts', {
          headers: { Origin: origin },
          data,
        }),
      },
    );
    await verifyCurrentPublicationAndWithdrawal(page, { editor, administrator, recoverySlug, publishedBody }, { useCookie, draftAction, setStage: (value) => { stage = value; } });
    stage = 'falha de gravação antes do envio e após commit';
    const readRecovery = createRecoveryReader(context.request, recoverySlug);
    const beforeFailure = await readRecovery();
    await verifyHistoricalPublication(page, { publishedBody, beforeFailure }, { withPublicationHistoryFixture, readRecovery, visibility, setStage: (value) => { stage = value; } });
    await verifyInterruptedEditorialWrites(page, beforeFailure, {
      readRecovery,
      setStage: (value) => { stage = value; },
    });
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
    await verifyEditorialSessionRecovery(
      page,
      { administrator, administratorOther, expiryCookie, preview, nativeAdmin },
      {
        useCookie,
        visibility,
        expireEditorialSession,
        post: (url, options) => context.request.post(url, options),
        setStage: (value) => { stage = value; },
      },
    );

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
