import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);

test('fixture integrada copia as dependências locais estáticas da migração', () => {
  const preparer = readFileSync(new URL('scripts/prepare-cms-foundation.mjs', root), 'utf8');
  const start = preparer.indexOf('const migrationTarget = ');
  const end = preparer.indexOf("cpSync(join(nativeNext, 'app')", start);
  assert.ok(start >= 0 && end > start);
  const section = preparer.slice(start, end);
  const block = /for \(const name of \[([\s\S]*?)\]\) \{/.exec(section);
  assert.ok(block, 'Lista explícita de módulos da fixture ausente');
  const names = [...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.ok(names.includes('adoption-import-evidence.mjs'));
  assert.ok(names.includes('provenance-proof.mjs'));
  assert.equal(new Set(names).size, names.length);
  assert.ok(
    section.includes("copyFileSync(join(content, 'editorial-routes.mts')"),
    'Contrato de rotas da fixture ausente',
  );
  const available = new Set([
    ...names.map((name) => 'cms-migration/' + name),
    'cms-content/editorial-routes.mts',
  ]);
  for (const path of available) {
    const source = readFileSync(new URL('experiments/' + path, root), 'utf8');
    for (const [, specifier] of source.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g)) {
      const resolved = new URL(specifier, 'file:///' + path).pathname.slice(1);
      assert.ok(available.has(resolved), path + ' -> ' + specifier);
    }
  }
});

test('fixture copies the typed TOTP adapter alongside both legacy paths', () => {
  const preparer = readFileSync(new URL('scripts/prepare-cms-foundation.mjs', root), 'utf8');
  assert.equal([...preparer.matchAll(/'native-totp\.mjs'/g)].length, 2);
  assert.equal([...preparer.matchAll(/'native-totp\.mts'/g)].length, 2);
  const config = JSON.parse(
    readFileSync(new URL('experiments/cms-foundation/tsconfig.payload-contracts.json', root), 'utf8'),
  );
  assert.ok(config.files.includes('native-totp.mts'));
});
