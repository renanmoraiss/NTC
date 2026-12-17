import assert from 'node:assert/strict';

type EditorLocator = {
  press(key: string): Promise<void>;
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  inputValue(): Promise<string>;
  isEnabled(): Promise<boolean>;
  isDisabled(): Promise<boolean>;
  nth(index: number): EditorLocator;
  locator(selector: string): EditorLocator;
  getByRole(role: 'button', options: { name: string; exact: true }): EditorLocator;
  getAttribute(name: string): Promise<string | null>;
  textContent(): Promise<string | null>;
  evaluate(predicate: (element: Element) => boolean): Promise<boolean>;
};
type EditorPage = {
  getByRole(role: 'button', options: { name: string; exact: true }): EditorLocator;
  getByLabel(label: string): EditorLocator;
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
