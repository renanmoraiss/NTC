import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type EditorLocator = {
  press(key: string): Promise<void>;
  check(): Promise<void>;
  count(): Promise<number>;
  innerText(): Promise<string>;
  filter(options: { hasText: string }): EditorLocator;
  waitFor(options?: { state: 'visible' }): Promise<void>;
  getByLabel(label: string, options?: { exact: true }): EditorLocator;
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  inputValue(): Promise<string>;
  isEnabled(): Promise<boolean>;
  isDisabled(): Promise<boolean>;
  nth(index: number): EditorLocator;
  locator(selector: string): EditorLocator;
  getByRole(role: 'button', options: { name: string; exact?: true }): EditorLocator;
  getAttribute(name: string): Promise<string | null>;
  textContent(): Promise<string | null>;
  evaluate(predicate: (element: Element) => boolean): Promise<boolean>;
};
type EditorPage = {
  getByRole(role: 'button', options: { name: string; exact?: true }): EditorLocator;
  getByLabel(label: string, options?: { exact: true }): EditorLocator;
  locator(selector: string): EditorLocator;
  emulateMedia(options: { colorScheme: 'light' | 'dark' }): Promise<void>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  evaluate(predicate: (scheme: 'light' | 'dark') => boolean, scheme: 'light' | 'dark'): Promise<boolean>;
};
type EditorLimits = { structure: number; request: number };

export async function verifyStructuredEditor(
  page: EditorPage,
  limits: EditorLimits,
  setStage: (stage: string) => void,
): Promise<void> {
  setStage('foco e tamanho do editor estruturado');
  const addHeading = page.getByRole('button', { name: 'Adicionar título de seção', exact: true });
  const block = (index: number) => page.locator('[data-ntc-draft-block="' + index + '"]');
  const focused = (locator: EditorLocator) => locator.evaluate((element) => element === document.activeElement);
  await addHeading.press('Enter');
  assert.ok(await focused(block(0)));
  await page.getByRole('button', { name: 'Remover bloco', exact: true }).press('Enter');
  assert.ok(await focused(page.getByRole('button', { name: 'Adicionar parágrafo', exact: true })));
  await addHeading.press('Enter');
  assert.ok(await focused(block(0)));
  await page.getByLabel('Título do bloco 1').fill('Seção visual');
  await page.getByRole('button', { name: 'Adicionar parágrafo', exact: true }).press('Enter');
  assert.ok(await focused(block(1)));
  await page.getByLabel('Texto do bloco 2 — trecho 1').fill('Parágrafo visual');
  await page.getByRole('button', { name: 'Subir bloco', exact: true }).nth(1).press('Enter');
  assert.ok(await focused(block(0)));
  assert.equal(await page.getByLabel('Texto do bloco 1 — trecho 1').inputValue(), 'Parágrafo visual');
  setStage('limites coerentes da estrutura e da solicitação');
  for (let index = 3; index <= 17; index += 1) {
    await page.getByRole('button', { name: 'Adicionar parágrafo', exact: true }).press('Enter');
    await page.getByLabel('Texto do bloco ' + index + ' — trecho 1').fill('a'.repeat(540));
    if (index === 13) {
      assert.equal(await page.getByRole('button', { name: 'Criar rascunho', exact: true }).isEnabled(), true);
    }
  }
  const structureBudget = page.locator('[data-ntc-draft-structure-budget]');
  const structure = await structureBudget.getAttribute('data-ntc-draft-structure-budget');
  const request = await page.locator('[data-ntc-draft-budget]').getAttribute('data-ntc-draft-budget');
  assert.ok(structure !== null && /^[0-9]+$/.test(structure));
  assert.ok(request !== null && /^[0-9]+$/.test(request));
  const structureSize = Number(structure);
  const requestSize = Number(request);
  assert.ok(Number.isSafeInteger(structureSize) && Number.isSafeInteger(requestSize));
  assert.ok(structureSize > limits.structure && requestSize < limits.request);
  assert.ok((await structureBudget.textContent())?.includes('Reduza os blocos ou categorias'));
  assert.equal(await page.getByRole('button', { name: 'Criar rascunho', exact: true }).isDisabled(), true);
  for (let index = 16; index >= 2; index -= 1) {
    await block(index).getByRole('button', { name: 'Remover bloco', exact: true }).click();
  }
  assert.equal(await page.getByRole('button', { name: 'Criar rascunho', exact: true }).isEnabled(), true);
}

export async function verifyResponsiveEditor(page: EditorPage): Promise<void> {
  const titleField = page.getByLabel('Título do rascunho');
  const summaryField = page.getByLabel('Resumo do rascunho');
  const focused = (locator: EditorLocator) => locator.evaluate((element) => element === document.activeElement);
  const form = page.locator('#ntc-draft-heading').locator('..').locator('form');
  const schemes: readonly ('light' | 'dark')[] = ['light', 'dark'];
  for (const colorScheme of schemes) {
    await page.emulateMedia({ colorScheme });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate((scheme) => matchMedia('(prefers-color-scheme: ' + scheme + ')').matches, colorScheme));
      assert.ok(await form.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      await titleField.press('Tab');
      assert.ok(await focused(summaryField));
      assert.ok(await summaryField.evaluate((element) => {
        const style = getComputedStyle(element);
        return element.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
      }));
      await summaryField.press('Shift+Tab');
      assert.ok(await focused(titleField));
      assert.equal(await titleField.inputValue(), 'Revisão no navegador');
    }
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
}

type DraftResponse = { status(): number; json(): Promise<unknown> };
type DraftEditorPage = EditorPage & {
  waitForResponse(predicate: (result: DraftResponse & { url(): string }) => boolean): Promise<DraftResponse>;
};
type MediaFixture = { id: number | string; alt: string };
type CreatedDraft = {
  id: number | string;
  revision: number;
  slug: string;
  summary: string;
  body: unknown[];
  categories: unknown[];
};

export function readCreatedEditorialDraft(value: unknown): CreatedDraft {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value));
  assert.ok('id' in value && (
    (typeof value.id === 'number' && Number.isSafeInteger(value.id) && value.id > 0) ||
    (typeof value.id === 'string' && value.id.length > 0)
  ));
  assert.ok('revision' in value && typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) && value.revision > 0);
  assert.ok('slug' in value && typeof value.slug === 'string' && value.slug.length > 0);
  assert.ok('summary' in value && typeof value.summary === 'string');
  assert.ok('body' in value && Array.isArray(value.body));
  assert.ok('categories' in value && Array.isArray(value.categories));
  return {
    id: value.id,
    revision: value.revision,
    slug: value.slug,
    summary: value.summary,
    body: value.body,
    categories: value.categories,
  };
}

export async function verifyInitialEditorialDraft(
  page: DraftEditorPage,
  input: { media: MediaFixture; editor: string; author: string; limits: EditorLimits },
  ports: {
    useCookie(cookie: string): Promise<void>;
    draftAction(button: string, status: number, message: string): Promise<DraftResponse>;
    post(data: Record<string, unknown>): Promise<DraftResponse>;
    visibility(hidden: boolean): Promise<void>;
    setStage(stage: string): void;
  },
): Promise<string> {
  const { media, editor, author, limits } = input;
  const { useCookie, draftAction, post, visibility, setStage } = ports;
  setStage('editorial real pelo navegador');
  const draftStatus = page.locator('[data-ntc-draft-status]');
  setStage('vínculo antes da primeira gravação');
  assert.equal(await page.getByLabel('Título do rascunho').isDisabled(), true);
  await page.getByRole('button', { name: 'Iniciar novo rascunho', exact: true }).click();
  await draftStatus.filter({ hasText: 'Sessão vinculada.' }).waitFor();
  await page.getByLabel('Identificador estável').fill('native-own');
  await page.getByLabel('Título do rascunho').fill('Rascunho no navegador');
  const literalMarkup = 'Prova visual sintética <img src=x onerror=alert(1)>';
  await page.getByLabel('Resumo do rascunho').fill(literalMarkup);
  await verifyStructuredEditor(
    page,
    limits,
    setStage,
  );
  const block = (index: number) => page.locator('[data-ntc-draft-block="' + index + '"]');
  setStage('identificador ocupado antes da primeira gravação');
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
  setStage('gravação e releitura do editor estruturado');
  const firstDraft = readCreatedEditorialDraft(await (await draftAction('Criar rascunho', 201, 'Rascunho salvo.')).json());
  setStage('seleção de imagem autorizada no navegador');
  const libraryResponse = page.waitForResponse(
    (result) => result.url() === origin + '/api/ntc/admin/drafts',
  );
  const libraryButton = page.getByRole('button', { name: 'Consultar imagens autorizadas' });
  await libraryButton.click();
  const libraryResult = await libraryResponse;
  assert.equal(libraryResult.status(), 200);
  const library = await libraryResult.json();
  assert.ok(typeof library === 'object' && library !== null && 'docs' in library);
  assert.deepEqual(library.docs, [media]);
  const libraryTable = page.locator('[data-ntc-media-page]');
  await libraryTable.waitFor({ state: 'visible' });
  assert.equal(await libraryTable.locator('tbody tr').count(), 1);
  const useImage = 'Usar imagem ' + media.id;
  await libraryTable.getByRole('button', { name: useImage, exact: true }).click();
  assert.equal(await libraryTable.count(), 0);
  const imageBlock = block(2);
  assert.equal(await imageBlock.getByLabel('ID da mídia').inputValue(), String(media.id));
  assert.equal(await imageBlock.getByLabel('Texto alternativo').inputValue(), media.alt);
  setStage('conflito real de gravação com outra sessão e reconciliação sem escrita');
  await page.getByLabel('Título do rascunho').fill('Título local em conflito');
  await useCookie(editor);
  const concurrent = await post({
      command: 'update',
      id: firstDraft.id,
      revision: firstDraft.revision,
      title: 'Revisão no navegador',
      summary: firstDraft.summary,
      body: [
        ...firstDraft.body,
        { blockType: 'image', media: media.id, alt: media.alt, caption: '' },
      ],
      categories: firstDraft.categories,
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
  assert.equal(await imageBlock.getByLabel('ID da mídia').inputValue(), String(media.id));
  const unchanged = await post({ command: 'get', slug: firstDraft.slug });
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
  assert.equal(await imageBlock.getByLabel('ID da mídia').inputValue(), String(media.id));
  console.log('OK: biblioteca real no Chromium, seleção e relação persistida.');

  const titleField = page.getByLabel('Título do rascunho');
  setStage('ocultação e revalidação do rascunho no navegador');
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
  setStage('editor responsivo e navegação por teclado');
  await verifyResponsiveEditor(page);
  console.log('OK: editor responsivo, foco visível e teclado em preferências clara e escura.');
  return literalMarkup;
}
