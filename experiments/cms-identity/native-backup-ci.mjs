import assert from 'node:assert/strict';
import { createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import { generateSync, ScureBase32Plugin } from 'otplib';
import { getPayload } from 'payload';
import { buildNativeHttpConfig } from './native-http-boundary.mjs';
import { loginNativeSession } from './native-session-transactions.mjs';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { matchNativeTotpStep } from './native-totp.mjs';
import { describeNativeFailure } from './native-auth-diagnostics.mjs';

let payload;
let seed;
try {
  const config = await buildNativeHttpConfig({
    origin: 'http://127.0.0.1:3202',
    secret: randomBytes(32).toString('hex'),
  });
  payload = await getPayload({ config, key: 'native-backup-ci' });
  assert.equal((await payload.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  const credentials = {
    email: 'backup-probe@example.invalid',
    password: randomBytes(32).toString('hex'),
  };
  const user = await payload.create({
    collection: 'users',
    data: { ...credentials, role: 'administrator', status: 'active' },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  const stored = await payload.findByID({
    collection: 'users',
    id: user.id,
    overrideAccess: true,
    showHiddenFields: true,
  });
  assert.equal(
    await payload.verifyEmail({ collection: 'users', token: stored._verificationToken }),
    true,
  );
  const session = await loginNativeSession(payload, credentials, true);
  const context = {
    key: createSecretKey(randomBytes(32)),
    keyId: 'backup-ci',
    scope: randomUUID(),
  };
  const service = createNativeMfaService(payload, context);
  const registration = await service.begin(session.token);
  assert.ok(registration);
  const uri = new URL(registration.uri);
  seed = Buffer.from(new ScureBase32Plugin().decode(uri.searchParams.get('secret')));
  const time = await payload.db.pool.query(
    'SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch',
  );
  const epoch = Number(time.rows[0].epoch);
  const code = generateSync({ secret: seed, epoch, digits: 6, period: 30 });
  assert.notEqual(matchNativeTotpStep(seed, code, epoch), null);
  const elevated = await service.activate(session.token, code);
  assert.equal(elevated.recoveryCodes.length, 8);
  assert.equal(await service.authorize(elevated.token, 'audit.read'), true);
  await payload.db.pool.query('INSERT INTO public.foundation_probes(label) VALUES ($1)', [
    'synthetic-backup-ci',
  ]);
  console.log('OK: fixture de backup com conta, sessão MFA, fator, recovery, conteúdo e auditoria.');
} catch (error) {
  console.error('Falha na fixture de backup: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  seed?.fill(0);
  if (payload) {
    try {
      await payload.destroy();
    } catch (error) {
      console.error('Falha no encerramento: ' + describeNativeFailure(error));
      process.exitCode = 1;
    }
  }
}
