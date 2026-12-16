import assert from 'node:assert/strict';
import test from 'node:test';
import { ADOPTION_EVIDENCE_PROFILE, parseAdoptionEvidencePin } from './native-adoption-pin.mts';

const pin = { id: 1, revision: 2147483647, profile: 'ntc-adoption-jsonb-v1', digest: 'a'.repeat(64) };

test('pin de adoção identifica somente evidência e cria cópia independente', () => {
  assert.equal(ADOPTION_EVIDENCE_PROFILE, pin.profile);
  const input = { ...pin };
  const parsed = parseAdoptionEvidencePin(input);
  assert.deepEqual(parsed, pin);
  assert.notEqual(parsed, input);
  input.id = 2;
  assert.equal(parsed.id, 1);
  assert.equal(Object.hasOwn(parsed, 'authorized'), false);
});

test('pin de adoção rejeita identidade, perfil, digest e propriedades extras inválidos', () => {
  for (const value of [undefined, null, 1, [], {}, { ...pin, id: '1' }, { ...pin, id: 0 },
    { ...pin, revision: 2147483648 }, { ...pin, revision: 1.5 }, { ...pin, profile: 'other' },
    { ...pin, digest: 'A'.repeat(64) }, { ...pin, digest: 'a'.repeat(64) + '\n' },
    { ...pin, digest: 'a'.repeat(63) }, { ...pin, authorized: true }, { ...pin, [Symbol('extra')]: 1 },
    Object.assign(Object.create(null), pin), Object.create(pin)]) {
    assert.equal(parseAdoptionEvidencePin(value), null);
  }
});

test('pin de adoção recusa getters e propriedades não enumeráveis sem executar código do getter', () => {
  let reads = 0;
  const accessor = { ...pin };
  Object.defineProperty(accessor, 'digest', { enumerable: true, get() { reads++; return pin.digest; } });
  assert.equal(parseAdoptionEvidencePin(accessor), null);
  assert.equal(reads, 0);
  const hidden = { ...pin };
  Object.defineProperty(hidden, 'revision', { enumerable: false });
  assert.equal(parseAdoptionEvidencePin(hidden), null);
});
