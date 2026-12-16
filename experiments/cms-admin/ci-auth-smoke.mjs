import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { isAdminFixtureEnvironmentAllowed, readAdminEnvironment } from './environment.mts';
import { hasHttpOnlyAttribute } from './cookie-attributes.mts';

const origin = 'http://127.0.0.1:3200';
const email = 'cms-ci@example.invalid';
const password = process.env.NTC_CMS_ADMIN_TEST_PASSWORD;
if (!isAdminFixtureEnvironmentAllowed() || !/^[a-f0-9]{64}$/.test(password ?? '')) {
  throw new Error('Teste HTTP autenticado exclusivo do CI hospedado.');
}
readAdminEnvironment();

const importMapSource = readFileSync(
  new URL('./app/(payload)/admin/importMap.js', import.meta.url),
  'utf8',
);
for (const component of ['Logo', 'Icon', 'LoginIntro', 'DashboardIntro']) {
  const key = '/app/(payload)/branding/Brand.jsx#' + component;
  assert.ok(
    importMapSource.includes('"' + key + '"') || importMapSource.includes("'" + key + "'"),
    'Componente institucional ausente no import map: ' + component,
  );
}
console.log('OK: quatro componentes institucionais presentes no import map gerado.');

function request(path, { method = 'GET', cookie, data } = {}) {
  return new Promise((resolve, reject) => {
    const body = data === undefined ? undefined : JSON.stringify(data);
    const headers = {
      Host: '127.0.0.1:3200',
      Origin: origin,
      Accept: path.startsWith('/admin') ? 'text/html' : '*/*',
      'User-Agent': 'NTC-CMS-HTTP-Smoke',
    };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request(
      { hostname: '127.0.0.1', port: 3200, path, method, headers },
      (res) => {
        let content = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          content += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, headers: res.headers, body: content });
        });
        res.on('error', reject);
      },
    );
    req.setTimeout(120000, () => req.destroy(new Error('HTTP request timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

// Não incluir corpo de resposta, cookie, token ou senha em mensagens de falha.
function json(response) {
  try {
    return JSON.parse(response.body);
  } catch {
    throw new Error('Resposta JSON inválida.');
  }
}

const loginPage = await request('/admin/login');
assert.equal(loginPage.status, 200);
assert.ok(loginPage.headers['content-type']?.includes('text/html'));
assert.ok(/noindex/i.test(loginPage.headers['x-robots-tag'] ?? ''));
assert.ok(
  /<html\b[^>]*\blang=["']pt(?:-BR)?["']/i.test(loginPage.body),
  'Idioma do painel inesperado.',
);
assert.ok(
  /<title>[^<]*NTC \/ UNIFEI[^<]*<\/title>/i.test(loginPage.body),
  'Identidade institucional ausente no título.',
);
// React/Next podem transportar componentes no stream RSC antes de montar o DOM.
console.log(
  'Diagnóstico HTML login: marca=' +
    /<div\b[^>]*data-ntc-brand="login"/.test(loginPage.body) +
    '; imagem=' +
    /<img\b[^>]*src="\/ntc-brand\/ntc-logo\.png"/.test(loginPage.body),
);
const logo = await request('/ntc-brand/ntc-logo.png');
assert.equal(logo.status, 200);
assert.match(logo.headers['content-type'] ?? '', /^image\/png\b/i);
console.log('OK: rota de login, idioma, título e recurso PNG confirmados via HTTP.');

const incorrect = await request('/api/users/login', {
  method: 'POST',
  data: { email, password: 'invalid-fixture-password' },
});
assert.ok([400, 401, 403].includes(incorrect.status), 'Senha incorreta não foi recusada.');
assert.ok(!json(incorrect).token, 'Login inválido expôs token.');
console.log('OK: senha incorreta recusada.');

const login = await request('/api/users/login', { method: 'POST', data: { email, password } });
assert.equal(login.status, 200);
assert.ok(json(login).user?.email === email, 'Conta autenticada inesperada.');
const sessionCookie = login.headers['set-cookie']?.find((value) =>
  value.startsWith('payload-token='),
);
assert.ok(typeof sessionCookie === 'string', 'Cookie de sessão ausente.');
assert.ok(hasHttpOnlyAttribute(sessionCookie), 'Cookie sem HttpOnly.');
const cookie = sessionCookie.split(';', 1)[0];
assert.ok(cookie.length > 'payload-token='.length, 'Cookie vazio.');
const me = await request('/api/users/me', { cookie });
assert.equal(me.status, 200);
assert.ok(json(me).user?.email === email, 'Sessão não reconhecida.');
console.log('OK: login HTTP e sessão por cookie HttpOnly confirmados.');

const dashboard = await request('/admin', { cookie });
assert.equal(dashboard.status, 200);
console.log(
  'Diagnóstico HTML painel: cabeçalho=' +
    dashboard.body.includes('id="ntc-admin-intro-heading"') +
    '; navegação=' +
    dashboard.body.includes('data-ntc-brand="navigation"'),
);

const probe = await request('/api/foundation-probes', { cookie });
assert.ok([401, 403].includes(probe.status), 'Coleção fechada acessível.');
console.log('OK: coleção sintética permanece fechada mesmo com sessão.');

// A prova visual usa DOM real; a segurança HTTP permanece obrigatória.
let presentationError;
try {
  const { verifyAdminPresentation } = await import('../../scripts/ci/cms-admin-browser.mjs');
  await verifyAdminPresentation(cookie);
} catch (error) {
  presentationError = error;
}

const logout = await request('/api/users/logout', { method: 'POST', cookie, data: {} });
assert.equal(logout.status, 200);
const anonymous = await request('/api/users/me', { cookie });
assert.equal(anonymous.status, 200);
assert.ok(json(anonymous).user === null, 'Sessão anterior ao logout permaneceu ativa.');
assert.ok(!json(anonymous).token, 'Sessão revogada expôs token.');
console.log('OK: logout HTTP e rejeição do cookie anterior confirmados.');
if (presentationError) throw presentationError;
