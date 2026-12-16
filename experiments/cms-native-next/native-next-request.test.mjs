import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareNativeNextRequest } from './native-next-request.mts';
const origin = 'http://127.0.0.1:3201';
const path = '/api/ntc/admin/navigation';
const draft = '/api/ntc/admin/drafts';
const privateUploadPath = '/api/ntc/admin/media/upload';
const options = { origin, privateUploadPath, isNativeHttpPath: p => [path, draft].includes(p), draftMaxBytes: 16384 };
const request = (p = path, body = '{}', headers = {}, method = 'POST') => new Request(origin + p, { method, headers: { host: new URL(origin).host, origin, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), ...headers }, ...(method === 'POST' ? { body } : {}) });
const read = (req, opts = options) => prepareNativeNextRequest(req, opts);
async function denied(req, status, opts = options) {
  const result = await read(req, opts);
  assert.equal(result.ok, false);
  assert.equal(result.response.status, status);
  assert.equal(result.response.headers.get('cache-control'), 'private, no-store');
  assert.equal(result.response.headers.get('x-frame-options'), 'DENY');
}
test('rejeita cabeçalhos divergentes antes de consumir o corpo', async () => {
  for (const headers of [{ host: 'evil.test' }, { origin: 'https://evil.test' }, { forwarded: '' }, { authorization: '' }, { 'x-http-method-override': '' }, { 'x-payload-http-method-override': '' }, { 'sec-fetch-site': 'cross-site' }, { 'x-forwarded-host': 'evil.test' }, { 'x-forwarded-proto': 'https' }, { 'x-forwarded-port': '443' }]) {
    const req = request(path, '{}', headers);
    await denied(req, 403);
    assert.equal(req.bodyUsed, false);
  }
});
test('normaliza somente proxies locais e preserva cookie, vínculo e corpo', async () => {
  const result = await read(request(path, '{}', { 'x-forwarded-host': new URL(origin).host, 'x-forwarded-proto': 'http', 'x-forwarded-port': '3201', cookie: 'a=b', 'x-ntc-draft-session': 'a'.repeat(64) }));
  assert.equal(result.ok, true);
  assert.equal(result.upload, false);
  for (const name of ['x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port']) assert.equal(result.request.headers.has(name), false);
  assert.equal(result.request.headers.get('cookie'), 'a=b');
  assert.equal(result.request.headers.get('x-ntc-draft-session'), 'a'.repeat(64));
  assert.equal(await result.request.text(), '{}');
});
test('rejeita método, rota e query não autorizados', async () => {
  await denied(request(path, '{}', {}, 'GET'), 404);
  await denied(request('/unknown'), 404);
  await denied(request(path + '?x=1'), 404);
});
test('upload mantém corpo original e não passa pelo limite JSON', async () => {
  const req = request(privateUploadPath, 'x'.repeat(5000), { 'content-type': 'application/octet-stream' });
  const result = await read(req);
  assert.equal(result.ok, true);
  assert.equal(result.upload, true);
  assert.equal(result.request, req);
  assert.equal(req.bodyUsed, false);
  await denied(request(privateUploadPath, 'x', { origin: 'https://evil.test' }), 403);
});
test('JSON exige tipo, tamanho declarado e ausência de transfer encoding', async () => {
  await denied(request(path, '{}', { 'content-type': 'text/plain' }), 415);
  for (const length of ['', '-1', '1e2', '4097']) await denied(request(path, '{}', { 'content-length': length }), 413);
  await denied(request(path, '{}', { 'transfer-encoding': 'chunked' }), 413);
});
test('limite de rascunho depende da configuração e tamanho real é conferido', async () => {
  const payload = 'x'.repeat(4097);
  await denied(request(path, payload), 413);
  assert.equal((await read(request(draft, payload))).ok, true);
  await denied(request(draft, payload), 413, { ...options, draftMaxBytes: undefined });
  await denied(request(path, '{}', { 'content-length': '3' }), 400);
  await denied(request(path, payload, { 'content-length': '2' }), 413);
});
test('corpo ausente ou stream com erro é rejeitado', async () => {
  await denied(new Request(origin + path, { method: 'POST', headers: { host: new URL(origin).host, origin, 'content-type': 'application/json', 'content-length': '0' } }), 400);
  const body = new ReadableStream({ pull(controller) { controller.error(new Error('read failed')); } });
  await denied(new Request(origin + path, { method: 'POST', headers: { host: new URL(origin).host, origin, 'content-type': 'application/json', 'content-length': '2' }, body, duplex: 'half' }), 400);
});
