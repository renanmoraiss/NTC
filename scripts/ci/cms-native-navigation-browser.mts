import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';

import {
  installNativeNavigationTransport,
  nativeNavigationOrigin,
} from './cms-native-navigation-transport.mts';
import { createNativeNavigationActions } from './cms-native-navigation-actions.mts';
import { prepareRestrictedMediaRecovery } from './cms-native-navigation-rights.mts';
import {
  createEditorialVisibility,
  createRecoveryReader,
  verifyInterruptedEditorialWrites,
  verifyEditorialSessionRecovery,
} from './cms-native-navigation-recovery.mts';
import { verifyNativePrivateUpload } from './cms-native-navigation-upload.mts';
import { verifyNativeNavigationAccess, verifyOperationalRoutesClosed, verifyAnonymousDashboardRedirect } from './cms-native-navigation-access.mts';
import { verifyInitialEditorialDraft } from './cms-native-navigation-editor.mts';
import { verifyEditorialRevisions } from './cms-native-navigation-revisions.mts';
import { verifyEditorialReview } from './cms-native-navigation-review.mts';
import { verifyRecoveredPublication } from './cms-native-navigation-publication.mts';
import { verifyCurrentPublicationAndWithdrawal, verifyHistoricalPublication } from './cms-native-navigation-history.mts';

const origin = nativeNavigationOrigin;
const preview = origin + '/ntc-admin-preview';
const nativeAdmin = origin + '/ntc-native-admin';

type BrowserResponse = {
  url(): string;
  status(): number;
  json(): Promise<unknown>;
  request(): { postData(): string | null; postDataJSON(): unknown; headers(): Record<string, string> };
};
type VisualLocator = {
  count(): Promise<number>;
  fill(value: string): Promise<void>;
  waitFor(options?: { state: 'visible' }): Promise<void>;
};
type BrowserPage = {
  locator(selector: string): VisualLocator;
  getByLabel(label: string): VisualLocator;
  setDefaultTimeout(timeout: number): void;
  setDefaultNavigationTimeout(timeout: number): void;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
} & Parameters<typeof createNativeNavigationActions<BrowserResponse>>[0]
  & Parameters<typeof createEditorialVisibility>[0]
  & Parameters<typeof verifyNativeNavigationAccess>[0]
  & Parameters<typeof verifyInitialEditorialDraft>[0]
  & Parameters<typeof verifyEditorialRevisions>[0]
  & Parameters<typeof verifyEditorialReview>[0]
  & Parameters<typeof verifyNativePrivateUpload>[0]
  & Parameters<typeof prepareRestrictedMediaRecovery<BrowserResponse>>[0]
  & Parameters<typeof verifyRecoveredPublication>[0]
  & Parameters<typeof verifyCurrentPublicationAndWithdrawal>[0]
  & Parameters<typeof verifyHistoricalPublication>[0]
  & Parameters<typeof verifyInterruptedEditorialWrites>[0]
  & Parameters<typeof verifyEditorialSessionRecovery>[0];
type HttpResponse = { status(): number; json(): Promise<unknown> };
type BrowserContext = Parameters<typeof installNativeNavigationTransport>[0] & {
  newPage(): Promise<BrowserPage>;
  request: {
    post(url: string, options: { headers: { Origin: string }; data: Record<string, unknown> }): Promise<HttpResponse>;
    get(url: string, options: { headers: { Origin: string } }): Promise<HttpResponse>;
  };
};
type Browser = {
  newContext(options: {
    viewport: { width: number; height: number };
    serviceWorkers: 'block';
    colorScheme: 'dark';
  }): Promise<BrowserContext>;
  close(): Promise<void>;
};
export type NavigationBrowserInputs = Parameters<typeof verifyNativeNavigationAccess>[1] & {
  administratorOther: string;
  expiryCookie: string;
  expireEditorialSession(): Promise<unknown>;
  content: { media: Parameters<typeof verifyInitialEditorialDraft>[1]['media'] };
  withPublicationHistoryFixture: Parameters<typeof verifyHistoricalPublication>[2]['withPublicationHistoryFixture'];
};
export type NavigationBrowserRuntime = {
  isLocalPersistenceAllowed(): boolean;
  launch(options: { headless: boolean }): Promise<Browser>;
  createImageBytes(): Promise<Buffer>;
  limits: Parameters<typeof verifyInitialEditorialDraft>[1]['limits'];
};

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
}: NavigationBrowserInputs, runtime: NavigationBrowserRuntime): Promise<void> {
  const { isLocalPersistenceAllowed, launch, createImageBytes, limits } = runtime;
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
  const browser = await launch({ headless: !review });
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

    const { refresh, readRecords, draftAction } = createNativeNavigationActions<BrowserResponse>(page);

    await verifyNativeNavigationAccess(
      page,
      { password, administrator, editor, author, content },
      { useCookie, refresh, readRecords, setStage: (value) => { stage = value; } },
    );
    const items = page.locator('[data-collection]');
    const visibility = createEditorialVisibility(page);
    const literalMarkup = await verifyInitialEditorialDraft(
      page,
      { media: content.media, editor, author, limits },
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
    const imageBytes = await createImageBytes();
    const savedImage = await verifyNativePrivateUpload(page, useCookie, imageBytes);
    console.log(
      'OK: upload privado real no Chromium, disponibilidade imediata e limpeza após recusa.',
    );

    const { recoverySlug, recoveryHeading, recoveryOriginal, inspectRights, decideRights, verifyAnonymousRightsCleanup } =
      await prepareRestrictedMediaRecovery(page, { savedImage, editor, author, administrator }, {
        useCookie,
        setStage: (value) => { stage = value; },
        post: (data) => context.request.post(origin + '/api/ntc/admin/drafts', {
          headers: { Origin: origin },
          data,
        }),
      });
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
    await verifyAnonymousRightsCleanup();

    await verifyOperationalRoutesClosed(page, author, {
      useCookie,
      readRecords,
      get: (url, options) => context.request.get(url, options),
      setStage: (value) => { stage = value; },
    });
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

    await verifyAnonymousDashboardRedirect(page, { useCookie, setStage: (value) => { stage = value; } });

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
        if (!(typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')) throw error;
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
