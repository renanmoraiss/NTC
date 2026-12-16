import assert from 'node:assert/strict';
import test from 'node:test';
import { isNativeHttpPath, readNativeHttpRequest, response } from './native-http-request.mts';

const origin = 'http://127.0.0.1:3201';
const login = '/api/users/login';
const draft = '/api/ntc/admin/drafts';
const credentials = { email: ' User@example.com ', password: ' pass ' };
function request(path, data = {}, options = {}) {
  const { headers = {}, method = 'POST', base = origin, raw } = options;
  return new Request(base + path, { method, headers: { host: '127.0.0.1:3201', origin, 'content-type': 'application/json', ...headers }, ...(method === 'GET' ? {} : { body: raw ?? JSON.stringify(data) }) });
}
const read = (req, options = {}) => readNativeHttpRequest(req, { origin, ...options });
async function denied(req, status, error, options) {
  const result = await read(req, options);
  assert.equal(result.ok, false);
  assert.equal(result.response.status, status);
  assert.deepEqual(await result.response.json(), { error });
  assert.equal(result.response.headers.get('cache-control'), 'private, no-store');
}

test('origem, host, proxies, authorization e overrides são recusados antes do corpo', async () => {
  for (const headers of [{ host: 'other' }, { origin: 'https://example.org' }, { forwarded: '' }, { 'x-forwarded-host': '' }, { 'x-forwarded-proto': '' }, { authorization: '' }, { 'x-http-method-override': '' }, { 'x-payload-http-method-override': '' }, { 'sec-fetch-site': 'cross-site' }]) {
    await denied(request(login, credentials, { headers, raw: '{' }), 403, 'forbidden');
  }
  await denied(request(login, credentials, { base: 'http://127.0.0.1:3202' }), 403, 'forbidden');
});

test('somente POST, rotas explícitas, sem query e JSON exato', async () => {
  assert.equal(isNativeHttpPath(login), true);
  assert.equal(isNativeHttpPath('/api/users'), false);
  await denied(request(login, {}, { method: 'GET' }), 404, 'not_found');
  await denied(request(login + '?x=1'), 404, 'not_found');
  await denied(request('/api/users'), 404, 'not_found');
  await denied(request(login, credentials, { headers: { 'content-type': 'application/json; charset=utf-8' } }), 415, 'unsupported_media_type');
});

test('JSON inválido, escalar e campos extras não passam; credenciais ficam intactas', async () => {
  await denied(request(login, {}, { raw: '{' }), 400, 'invalid_request');
  for (const data of [null, [], 42, { ...credentials, role: 'administrator' }, { ...credentials, email: 'a'.repeat(255) }, { ...credentials, password: 'a'.repeat(257) }]) await denied(request(login, data), 400, 'invalid_request');
  assert.deepEqual(await read(request(login, credentials)), { ok: true, path: login, data: credentials, login: true, content: false, draft: false, rights: false });
});

test('códigos MFA e rotas sem corpo têm formato fechado', async () => {
  const path = '/api/ntc/mfa/verify';
  for (const data of [{ code: 123 }, { code: 'a'.repeat(33) }, { code: '123456', assurance: 'mfa' }, {}]) await denied(request(path, data), 400, 'invalid_request');
  assert.equal((await read(request(path, { code: '001234' }))).ok, true);
  await denied(request('/api/users/logout', { token: 'x' }), 400, 'invalid_request');
  assert.equal((await read(request('/api/users/logout'))).ok, true);
});

test('limites em bytes e exceção editorial somente para create/update', async () => {
  const writer = { maxBodyBytes: 10000, validate: () => true };
  await denied(request(login, { email: 'é'.repeat(2100), password: 'p' }), 413, 'too_large');
  for (const command of ['create', 'update']) assert.equal((await read(request(draft, { command, text: 'a'.repeat(5000) }), { draftWriter: writer })).ok, true);
  await denied(request(draft, { command: 'submit', text: 'a'.repeat(5000) }), 413, 'too_large', { draftWriter: writer });
  await denied(request(draft, { command: 'create', text: 'a'.repeat(10000) }), 413, 'too_large', { draftWriter: writer });
});

test('serviços editoriais ausentes ou validação recusada; resposta mantém cabeçalhos', async () => {
  for (const [path, key] of [[draft, 'draftWriter'], ['/api/ntc/admin/content', 'contentReader'], ['/api/ntc/admin/media/rights', 'mediaRights']]) {
    await denied(request(path), 404, 'not_found');
    await denied(request(path), 400, 'invalid_request', { [key]: { validate: () => false } });
    assert.equal((await read(request(path), { [key]: { validate: () => true } })).ok, true);
  }
  const r = response(200, { ok: true });
  assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
});
