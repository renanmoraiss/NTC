import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

const origin = 'http://127.0.0.1:3200';

function request(path, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3200,
        path,
        method,
        headers: {
          Host: '127.0.0.1:3200',
          ...headers,
        },
      },
      (res) => {
        let body = '';

        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body,
          });
        });
        res.on('error', reject);
      },
    );

    req.setTimeout(120000, () => {
      req.destroy(new Error('HTTP request timeout'));
    });

    req.on('error', reject);
    req.end();
  });
}

test('anonymous session does not expose a user or token', async () => {
  const response = await request('/api/users/me');

  assert.equal(response.status, 200);

  const data = JSON.parse(response.body);

  assert.equal(data.user, null);
  assert.ok(!data.token);
});

test('anonymous user cannot list accounts', async () => {
  const response = await request('/api/users');
  assert.ok([401, 403].includes(response.status));
});

test('anonymous user cannot read foundation probes', async () => {
  const response = await request('/api/foundation-probes');
  assert.ok([401, 403].includes(response.status));
});

const deniedRequests = [
  ['external host', 'GET', { Host: 'example.com' }],
  ['external forwarded host', 'GET', { 'X-Forwarded-Host': 'example.com' }],
  ['external origin', 'GET', { Origin: 'https://example.com' }],
  ['different local origin', 'GET', { Origin: 'http://127.0.0.1:3000' }],
  ['null origin', 'GET', { Origin: 'null' }],
  ['cross-site request', 'GET', { 'Sec-Fetch-Site': 'cross-site' }],
  ['mutation without origin', 'POST', {}],
  ['mutation with external origin', 'POST', { Origin: 'https://example.com' }],
];

for (const [name, method, headers] of deniedRequests) {
  test('proxy rejects ' + name, async () => {
    const response = await request('/api/users/me', method, headers);

    assert.equal(response.status, 403);
    assert.equal(response.body, 'Forbidden');
  });
}

test('local origin is accepted', async () => {
  const response = await request('/api/users/me', 'GET', {
    Origin: origin,
  });

  assert.equal(response.status, 200);
});

test('administrative responses prevent indexing and caching', async () => {
  const response = await request('/api/users/me');

  assert.match(response.headers['x-robots-tag'] ?? '', /noindex/i);
  assert.match(response.headers['cache-control'] ?? '', /no-store/i);
  assert.equal(response.headers['x-frame-options'], 'DENY');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
});
