import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { canonical, fingerprint, isPlainObject } from './canonical-fingerprint.mts';

const hash = text => createHash('sha256').update(text).digest('hex');

test('preserva vetores SHA-256 e ordenação de propriedades aninhadas', () => {
  assert.equal(fingerprint('abc'), '6cc43f858fbb763301637b5af970e2a46b46f461f27e5a0f41e009c59b827b25');
  const input = { z: [{ b: 2, a: 1 }, 'texto'], a: { y: 3, x: 4 } };
  assert.equal(fingerprint(input), hash('{"a":{"x":4,"y":3},"z":[{"a":1,"b":2},"texto"]}'));
  assert.equal(fingerprint(input), fingerprint({ a: { x: 4, y: 3 }, z: [{ a: 1, b: 2 }, 'texto'] }));
  assert.deepEqual(input, { z: [{ b: 2, a: 1 }, 'texto'], a: { y: 3, x: 4 } });
});

test('ordem de arrays permanece significativa e referências não são modificadas', () => {
  const input = Object.freeze([Object.freeze({ z: 2, a: 1 }), 3]);
  assert.notEqual(fingerprint(input), fingerprint([3, input[0]]));
  assert.deepEqual(canonical(input), [{ a: 1, z: 2 }, 3]);
  assert.notEqual(canonical(input), input);
});

test('objetos sem protótipo e chaves especiais mantêm os dados', () => {
  const input = Object.assign(Object.create(null), JSON.parse('{"z":2,"__proto__":{"fixture":true},"a":1}'));
  assert.equal(isPlainObject(input), true);
  const output = canonical(input);
  assert.equal(Object.getPrototypeOf(output), Object.prototype);
  assert.equal(Object.hasOwn(output, '__proto__'), true);
  assert.equal(fingerprint(input), hash('{"__proto__":{"fixture":true},"a":1,"z":2}'));
});

test('semântica JSON histórica preserva valores omitidos, datas e números especiais', () => {
  const input = { z: undefined, date: new Date('2020-01-01T00:00:00.000Z'), numbers: [NaN, Infinity, -Infinity, -0, undefined], unicode: 'ação' };
  assert.equal(fingerprint(input), hash('{"date":"2020-01-01T00:00:00.000Z","numbers":[null,null,null,0,null],"unicode":"ação"}'));
  assert.equal(isPlainObject(input.date), false);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(null), false);
});

test('entradas não serializáveis falham sem criar um digest alternativo', () => {
  const circular = {}; circular.self = circular;
  for (const value of [undefined, 1n, circular, Symbol('fixture')]) assert.throws(() => fingerprint(value));
});
