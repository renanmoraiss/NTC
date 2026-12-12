import { generateURI, ScureBase32Plugin, verifySync } from 'otplib';

const period = 30;
const base32 = new ScureBase32Plugin();

function options(seed) {
  if (!Buffer.isBuffer(seed) || seed.length !== 20) throw new Error('Fator TOTP inválido.');
  return { secret: seed, strategy: 'totp', algorithm: 'sha1', digits: 6, period };
}

// Compatibilidade com autenticadores comuns. A URI contém o segredo: não registrar.
export function nativeTotpUri(seed, accountId) {
  const config = options(seed);
  if (!Number.isSafeInteger(accountId) || accountId < 1 || accountId > 2147483647) {
    throw new Error('Conta TOTP inválida.');
  }
  return generateURI({
    ...config,
    issuer: 'NTC UNIFEI',
    label: 'Conta ' + accountId,
    secret: base32.encode(seed),
  });
}

// A época vem do banco no serviço, nunca do cliente. Janela: atual e anterior.
// Examinar ambos antes de aplicar o high-water mark, para recusar coincidências.
export function matchNativeTotpStep(seed, code, epoch, lastStep = null) {
  const config = options(seed);
  if (
    !Number.isSafeInteger(epoch) ||
    epoch < 0 ||
    epoch > 253402300799 ||
    (lastStep !== null && (!Number.isSafeInteger(lastStep) || lastStep < 0))
  ) {
    throw new Error('Relógio ou estado TOTP inválido.');
  }
  if (typeof code !== 'string' || code.length !== 6 || !/^[0-9]{6}$/.test(code)) return null;
  const current = Math.floor(epoch / period);
  const matches = [];
  for (const step of [current, current - 1]) {
    if (step < 0) continue;
    const result = verifySync({ ...config, token: code, epoch: step * period, epochTolerance: 0 });
    if (result.valid) {
      if (result.timeStep !== step) throw new Error('Resultado TOTP incompatível.');
      matches.push(step);
    }
  }
  if (matches.length !== 1) return null;
  const step = matches[0];
  return lastStep === null || step > lastStep ? step : null;
}
