import { createHash, randomBytes } from 'node:crypto';
import { openTotpSecret, type TotpEnvelope } from './totp-envelope.mts';
import { matchTotpTimeStep } from './totp.mts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const unavailable = () => new Error('Verificação MFA indisponível.');
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value);
const isUuid = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
type Context = { accountId: string; factorId: string; challengeId: string; securityVersion: bigint; purpose: 'enrollment' | 'authentication' };
type Binding = Readonly<{ accountId: string; factorId: string; keyVersion: number }>;
type KeyedBinding = Binding & Readonly<{ keyId: string }>;
type QueryResult = { rows?: unknown[]; command?: string };
type Client = { query(sql: string, values?: (string | Buffer)[]): Promise<QueryResult>; release(discard: boolean): void | Promise<void> };
type Connect = () => Promise<Client>;
type Mode = { keyed: false; open(binding: Binding, envelope: TotpEnvelope): Promise<unknown> } |
  { keyed: true; open(binding: KeyedBinding, envelope: TotpEnvelope): Promise<unknown> };

export function mfaChallengeVerifier(token: unknown): Buffer {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw unavailable();
  return createHash('sha256')
    .update('ntc:mfa:challenge:v1:', 'ascii')
    .update(Buffer.from(token, 'hex'))
    .digest();
}

export function createMfaChallengeToken(): { token: string; verifier: Buffer } {
  const token = randomBytes(32).toString('hex');
  return { token, verifier: mfaChallengeVerifier(token) };
}

function validate(context: unknown, code: unknown): asserts context is Context {
  if (
    !isRow(context) || !isUuid(context.accountId) || !isUuid(context.factorId) || !isUuid(context.challengeId) ||
    typeof context.securityVersion !== 'bigint' ||
    context.securityVersion < 1n ||
    context.securityVersion > 9223372036854775807n ||
    (context.purpose !== 'enrollment' && context.purpose !== 'authentication') ||
    typeof code !== 'string' || !/^[0-9]{6}$/.test(code)
  ) throw unavailable();
}

function one(result: QueryResult): Row {
  if (!Array.isArray(result?.rows) || result.rows.length !== 1 || !isRow(result.rows[0])) throw unavailable();
  return result.rows[0];
}

// Experimental. connect entrega conexão exclusiva; release(true) a descarta.
// Caminho legado exclusivamente para fixtures anteriores, sem acesso de runtime.
// context é produzido pelo serviço pré-MFA confiável, nunca pelo corpo HTTP.
// Não cria sessão nem implementa autorização da etapa primária.
export async function verifyMfaChallenge({ connect, getKey }: { connect: Connect; getKey(version: number): unknown }, context: unknown, token: unknown, code: unknown): Promise<true> {
  return verify(connect, { keyed: false, async open(binding, envelope) {
    const suppliedKey = getKey(binding.keyVersion);
    if (!Buffer.isBuffer(suppliedKey) || suppliedKey.length !== 32) throw unavailable();
    const key = Buffer.from(suppliedKey);
    try {
      return openTotpSecret(envelope, key, binding);
    } finally {
      key.fill(0);
    }
  } }, context, token, code);
}

// open recebe a identidade opaca e o envelope, nunca devolve material de chave.
// O segredo TOTP retornado é uma cópia exclusiva transferida ao verificador.
export async function verifyMfaChallengeWithProvider({ connect, open }: { connect: Connect; open(binding: KeyedBinding, envelope: TotpEnvelope): Promise<unknown> }, context: unknown, token: unknown, code: unknown): Promise<true> {
  return verify(connect, { keyed: true, open }, context, token, code);
}

async function verify(connect: Connect, mode: Mode, context: unknown, token: unknown, code: unknown): Promise<true> {
  validate(context, code);
  const verifier = mfaChallengeVerifier(token);
  const { accountId, factorId, challengeId, securityVersion, purpose } = context;
  const args = [accountId, securityVersion.toString(), factorId, challengeId, purpose, verifier];
  let client: Client | undefined;
  let discard = false;
  let secret: unknown;
  try {
    client = await connect();
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL synchronous_commit = 'on'");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
    const factor = one(
      await client.query(
        mode.keyed
          ? 'SELECT * FROM ntc_identity.prepare_mfa_verification_keyed($1, $2, $3, $4, $5, $6)'
          : 'SELECT * FROM ntc_identity.prepare_mfa_verification($1, $2, $3, $4, $5, $6)',
        args,
      ),
    );
    if (
      typeof factor.key_version !== 'number' || !Number.isInteger(factor.key_version) ||
      factor.key_version < 1 || factor.key_version > 2147483647 ||
      typeof factor.now_ms !== 'string' || !/^[0-9]{1,16}$/.test(factor.now_ms) ||
      !Number.isSafeInteger(Number(factor.now_ms)) ||
      !Buffer.isBuffer(factor.nonce) || factor.nonce.length !== 12 ||
      !Buffer.isBuffer(factor.ciphertext) || factor.ciphertext.length !== 20 ||
      !Buffer.isBuffer(factor.auth_tag) || factor.auth_tag.length !== 16
    ) throw unavailable();
    const binding = { accountId, factorId, keyVersion: factor.key_version };
    const envelope = { nonce: factor.nonce, ciphertext: factor.ciphertext, authTag: factor.auth_tag };
    if (mode.keyed) {
      if (!isUuid(factor.key_id)) throw unavailable();
      secret = await mode.open(Object.freeze({ ...binding, keyId: factor.key_id }), envelope);
    } else {
      secret = await mode.open(Object.freeze(binding), envelope);
    }
    if (!Buffer.isBuffer(secret) || secret.length !== 20) throw unavailable();
    const step = matchTotpTimeStep(secret, code, Number(factor.now_ms));
    if (step === null) throw unavailable();
    await client.query('SELECT ntc_identity.consume_mfa_challenge($1, $2, $3, $4, $5, $6, $7)', [
      ...args,
      step.toString(),
    ]);
    // Se COMMIT falhar, resultado é indeterminado: nunca retornar sucesso ou repetir.
    discard = true;
    if ((await client.query('COMMIT'))?.command !== 'COMMIT') throw unavailable();
    discard = false;
    return true;
  } catch {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
    }
    throw unavailable();
  } finally {
    if (Buffer.isBuffer(secret)) secret.fill(0);
    verifier.fill(0);
    if (client) {
      try {
        await client.release(discard);
      } catch {
        throw unavailable();
      }
    }
  }
}
