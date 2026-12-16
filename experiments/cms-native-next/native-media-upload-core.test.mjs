import assert from 'node:assert/strict';
import test from 'node:test';
import { runPrivateUpload, privateUploadPath } from './native-media-upload-core.mts';

class SessionDenied extends Error {}
const headers = { 'content-type': 'application/octet-stream', 'content-length': '3', 'x-ntc-media-title': encodeURIComponent('Imagem'), 'x-ntc-media-alt': encodeURIComponent('Descrição'), cookie: 'test' };
function request(changes = {}, body = Buffer.from('abc')) {
  return new Request('http://127.0.0.1:3201' + privateUploadPath, { method: 'POST', headers: { ...headers, ...changes }, body, duplex: 'half' });
}
function fixture(options = {}) {
  const calls = [];
  const payload = {};
  const deps = {
    enabled: true,
    SessionDenied,
    async load() { calls.push('load'); return payload; },
    async admit(p) { assert.equal(p, payload); calls.push('admit'); return options.admit ?? true; },
    readToken(cookie) { assert.equal(cookie, 'test'); calls.push('token'); return options.missing ? null : 'token'; },
    authority(p) {
      assert.equal(p, payload);
      return {
        async check(token) { assert.equal(token, 'token'); calls.push('check'); if (options.wait) await options.wait; return options.check ?? true; },
        async store(token, input) { assert.equal(token, 'token'); calls.push('store'); assert.deepEqual(input, { title: 'Imagem', alt: 'Descrição', bytes: Buffer.from('abc') }); if (options.error) throw options.error; return options.store ?? { status: 201, body: { id: 12 } }; },
      };
    },
    async audit(p, action, outcome) { assert.equal(p, payload); calls.push([action, outcome]); if (options.auditError) throw new Error('private audit error'); },
  };
  return { calls, deps, run: (req = request()) => runPrivateUpload(req, deps) };
}
async function expectStatus(promise, status, error) {
  const r = await promise;
  assert.equal(r.status, status);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  if (error) assert.deepEqual(await r.json(), { error });
  return r;
}

test('fixture, tipo, tamanho, encoding e rótulos recusados antes de carregar Payload', async () => {
  const f = fixture();
  f.deps.enabled = false;
  await expectStatus(f.run(), 404, 'not_found');
  f.deps.enabled = true;
  for (const [changes, status, error] of [[{ 'content-type': 'image/png' }, 415, 'unsupported_media_type'], [{ 'content-length': '0' }, 413, 'too_large'], [{ 'content-length': '5242881' }, 413, 'too_large'], [{ 'content-length': '03' }, 413, 'too_large'], [{ 'transfer-encoding': 'chunked' }, 413, 'too_large'], [{ 'content-encoding': 'gzip' }, 415, 'unsupported_media_type'], [{ 'x-ntc-media-title': '%41' }, 400, 'invalid_media'], [{ 'x-ntc-media-alt': '%0A' }, 400, 'invalid_media'], [{ 'x-ntc-media-title': '%' }, 400, 'invalid_media']]) await expectStatus(f.run(request(changes)), status, error);
  assert.deepEqual(f.calls, []);
});

test('admissão e autorização antecedem leitura, e escrita usa nova autorização', async () => {
  const f = fixture();
  const r = await expectStatus(f.run(), 201);
  assert.deepEqual(await r.json(), { id: 12 });
  assert.deepEqual(f.calls, ['load', 'admit', 'token', 'check', 'store']);
  const denied = fixture({ check: false });
  await expectStatus(denied.run(), 403, 'forbidden');
  assert.deepEqual(denied.calls, ['load', 'admit', 'token', 'check', ['http.denial', 'denied']]);
  const later = fixture({ store: false });
  await expectStatus(later.run(), 403, 'forbidden');
  assert.deepEqual(later.calls.slice(-2), ['store', ['http.denial', 'denied']]);
});

test('limite declarado exato, corpo ausente e stream com falha não escrevem', async () => {
  for (const req of [request({ 'content-length': '4' }), request({ 'content-length': '2' }), request({}, null), request({}, new ReadableStream({ pull(controller) { controller.error(new Error('network')); } }))]) {
    const f = fixture();
    await expectStatus(f.run(req), 400, 'invalid_media');
    assert.equal(f.calls.includes('store'), false);
  }
});

test('admissão recusada, sessão ausente e erros internos não expõem detalhes', async () => {
  const limited = fixture({ admit: false });
  await expectStatus(limited.run(), 429, 'rate_limited');
  assert.deepEqual(limited.calls, ['load', 'admit']);
  const missing = fixture({ missing: true });
  await expectStatus(missing.run(), 401, 'authentication_failed');
  assert.deepEqual(missing.calls.at(-1), ['http.denial', 'denied']);
  const broken = fixture({ error: new Error('secret') });
  await expectStatus(broken.run(), 500, 'authentication_failed');
  assert.deepEqual(broken.calls.at(-1), ['http.error', 'error']);
  const audit = fixture({ missing: true, auditError: true });
  await expectStatus(audit.run(), 500, 'authentication_failed');
});

test('somente duas transferências concorrentes; libera vagas ao concluir ou falhar', async () => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const a = fixture({ wait }), b = fixture({ wait, error: new Error('failure') });
  const first = a.run(), second = b.run();
  const third = fixture();
  await expectStatus(third.run(), 429, 'rate_limited');
  assert.equal(third.calls.length, 0);
  release();
  await expectStatus(first, 201);
  await expectStatus(second, 500, 'authentication_failed');
  await expectStatus(third.run(), 201);
});
