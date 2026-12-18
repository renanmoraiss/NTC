import { Buffer } from 'node:buffer';
import { generateURI, ScureBase32Plugin, verifySync } from 'otplib';
import type { OTPFunctionalOptions } from 'otplib';

const period = 30;
const base32 = new ScureBase32Plugin();

function options(seed: unknown) {
  if (!Buffer.isBuffer(seed) || seed.length !== 20) throw new Error('Fator TOTP inválido.');
  return {
    secret: seed,
    strategy: 'totp',
    algorithm: 'sha1',
    digits: 6,
    period,
  } satisfies OTPFunctionalOptions;
}

// Compatibilidade com autenticadores comuns. A URI contém o segredo: não registrar.
export function nativeTotpUri(seed: unknown, accountId: unknown): string {
  const config = options(seed);
  if (
    typeof accountId !== 'number' ||
    !Number.isSafeInteger(accountId) ||
    accountId < 1 ||
    accountId > 2147483647
  ) {
    throw new Error('Conta TOTP inválida.');
  }
  return generateURI({
    ...config,
    issuer: 'NTC UNIFEI',
    label: 'Conta ' + accountId,
    secret: base32.encode(config.secret),
  });
}

// A época vem do banco no serviço, nunca do cliente. Janela: atual e anterior.
// Examinar ambos antes de aplicar o high-water mark, para recusar coincidências.
export function matchNativeTotpStep(
  seed: unknown,
  code: unknown,
  epoch: unknown,
  lastStep: unknown = null,
): number | null {
  const config = options(seed);
  if (
    typeof epoch !== 'number' ||
    !Number.isSafeInteger(epoch) ||
    epoch < 0 ||
    epoch > 253402300799 ||
    (lastStep !== null &&
      (typeof lastStep !== 'number' || !Number.isSafeInteger(lastStep) || lastStep < 0))
  ) {
    throw new Error('Relógio ou estado TOTP inválido.');
  }
  if (typeof code !== 'string' || code.length !== 6 || !/^[0-9]{6}$/.test(code)) return null;
  const current = Math.floor(epoch / period);
  const matches: number[] = [];
  for (const step of [current, current - 1]) {
    if (step < 0) continue;
    const result = verifySync({ ...config, token: code, epoch: step * period, epochTolerance: 0 });
    if (result.valid) {
      if (!('timeStep' in result) || result.timeStep !== step)
        throw new Error('Resultado TOTP incompatível.');
      matches.push(step);
    }
  }
  const [step] = matches;
  if (matches.length !== 1 || step === undefined) return null;
  return lastStep === null || step > lastStep ? step : null;
}
