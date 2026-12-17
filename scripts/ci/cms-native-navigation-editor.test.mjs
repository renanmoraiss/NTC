import assert from 'node:assert/strict';
import test from 'node:test';
import { readCreatedEditorialDraft, verifyResponsiveEditor, verifyStructuredEditor } from './cms-native-navigation-editor.mts';

const limits = { structure: 8192, request: 16384 };
function fixture({ structure = '9000', request = '10000', focusFails = false, overflow = false, outline = '2px' } = {}) {
  const calls = [];
  let count = 0;
  let focus = '';
  let scheme = 'dark';
  const elements = new Map();
  const block = (i) => '[data-ntc-draft-block="' + i + '"]';
  const title = 'Título do rascunho';
  const summary = 'Resumo do rascunho';
  function element(name) {
    if (!elements.has(name)) elements.set(name, {
      scrollWidth: overflow ? 102 : 100,
      clientWidth: 100,
      matches: (selector) => selector === ':focus-visible',
    });
    return elements.get(name);
  }
  function locator(name) {
    return {
      async press(key) {
        calls.push(['press', name, key]);
        if (name === 'Adicionar título de seção' || name === 'Adicionar parágrafo') focus = block(count++);
        if (name === 'Remover bloco') { count--; focus = 'Adicionar parágrafo'; }
        if (name === 'Subir bloco:1') focus = block(0);
        if (name === title && key === 'Tab') focus = summary;
        if (name === summary && key === 'Shift+Tab') focus = title;
      },
      async click() { calls.push(['click', name]); count--; },
      async fill(value) { calls.push(['fill', name, value]); },
      async inputValue() { return name === title ? 'Revisão no navegador' : 'Parágrafo visual'; },
      async isEnabled() { return count < 17; },
      async isDisabled() { return count >= 17; },
      nth(index) { return locator(name + ':' + index); },
      locator(selector) { return locator(name + '/' + selector); },
      getByRole(role, options) { return locator(name + '/' + options.name); },
      async getAttribute(attribute) { return attribute === 'data-ntc-draft-structure-budget' ? structure : request; },
      async textContent() { return 'Reduza os blocos ou categorias'; },
      async evaluate(predicate) {
        const oldDocument = globalThis.document;
        const oldStyle = globalThis.getComputedStyle;
        globalThis.document = { activeElement: focusFails ? {} : element(focus) };
        globalThis.getComputedStyle = () => ({ outlineStyle: 'solid', outlineWidth: outline });
        try { return predicate(element(name)); }
        finally { globalThis.document = oldDocument; globalThis.getComputedStyle = oldStyle; }
      },
    };
  }
  const page = {
    locator,
    getByLabel: locator,
    getByRole: (role, options) => locator(options.name),
    async emulateMedia(options) { scheme = options.colorScheme; calls.push(['scheme', scheme]); },
    async setViewportSize(size) { calls.push(['viewport', size.width, size.height]); },
    async evaluate(predicate, value) {
      const previous = globalThis.matchMedia;
      globalThis.matchMedia = (query) => ({ matches: query === '(prefers-color-scheme: ' + scheme + ')' });
      try { return predicate(value); }
      finally { globalThis.matchMedia = previous; }
    },
  };
  return { page, calls, structured: () => verifyStructuredEditor(page, limits, (stage) => calls.push(['stage', stage])) };
}

test('structured editing preserves focus, the intermediate allowed size, and removes all excess blocks', async () => {
  const f = fixture();
  await f.structured();
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'stage'), [
    ['stage', 'foco e tamanho do editor estruturado'],
    ['stage', 'limites coerentes da estrutura e da solicitação'],
  ]);
  assert.equal(f.calls.filter(([kind, , value]) => kind === 'fill' && value === 'a'.repeat(540)).length, 15);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'click').map(([, name]) => name),
    Array.from({ length: 15 }, (_, i) => '[data-ntc-draft-block="' + (16 - i) + '"]/Remover bloco'));
});

test('missing, malformed or out-of-range budgets fail before block removal', async () => {
  for (const options of [{ structure: null }, { request: null }, { request: '' }, { structure: '8192' }, { request: '16384' }, { structure: '9007199254740993' }]) {
    const f = fixture(options);
    await assert.rejects(f.structured());
    assert.ok(!f.calls.some(([kind]) => kind === 'click'));
  }
});

test('responsive proof covers both schemes and sizes, then restores mobile dark mode', async () => {
  const f = fixture();
  await verifyResponsiveEditor(f.page);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'scheme' || kind === 'viewport'), [
    ['scheme', 'light'], ['viewport', 390, 844], ['viewport', 1280, 844],
    ['scheme', 'dark'], ['viewport', 390, 844], ['viewport', 1280, 844],
    ['scheme', 'dark'], ['viewport', 390, 844],
  ]);
  assert.equal(f.calls.filter(([kind]) => kind === 'press').length, 8);
});

test('lost focus, layout overflow or inadequate focus outline fails the proof', async () => {
  await assert.rejects(fixture({ focusFails: true }).structured());
  for (const options of [{ focusFails: true }, { overflow: true }, { outline: '1px' }]) {
    await assert.rejects(verifyResponsiveEditor(fixture(options).page));
  }
});

test('created editorial draft validates fields used by the concurrent write', () => {
  const draft = { id: 42, revision: 1, slug: 'managed-ui-ci', summary: 'Resumo', body: [{ blockType: 'heading' }], categories: [] };
  assert.deepEqual(readCreatedEditorialDraft({ ...draft, privateField: true }), draft);
  for (const invalid of [null, [], { ...draft, id: null }, { ...draft, revision: 0 }, { ...draft, revision: 1.5 }, { ...draft, slug: '' }, { ...draft, summary: null }, { ...draft, body: {} }, { ...draft, categories: null }]) {
    assert.throws(() => readCreatedEditorialDraft(invalid));
  }
});
