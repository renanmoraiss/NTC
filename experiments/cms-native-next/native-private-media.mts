import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { permitsNativeAction } from '../cms-identity/native-access-policy.mts';
import type { NativeMfaActor } from '../cms-identity/native-access-policy.mts';
import { auditSecurity } from '../cms-identity/native-security-events.mts';
import { validReferenceId } from './native-draft-structure-contract.mts';

type Actor = NativeMfaActor & { id: number };
type Client = {
  query(
    sql: string,
    values: (string | number | Buffer | null)[],
  ): Promise<{ rowCount: number | null; rows: unknown[] }>;
};
type ImageFormat = 'jpeg' | 'png' | 'webp';
type NormalizedImage = { bytes: Buffer; width: number; height: number; digest: Buffer };
type Failure = {
  status: 400 | 409;
  body: { error: 'invalid_media' | 'conflict' | 'media_quota' };
};
type MediaProjection = {
  id: number;
  status: 'published';
  rights: 'authorized';
  mimeType: 'image/png';
  width: number;
  height: number;
  size: number;
  sha256: string;
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const nonnegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
// O pg retorna bigint como texto. Manter a comparação de cota exata.
const byteCount = (value: unknown): bigint | null =>
  typeof value === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(value) ? BigInt(value) : null;

const maxBytes = 5 * 1024 * 1024;
const maxPixels = 4000000;
const maxDimension = 4096;
const ownerMaxItems = 20;
const ownerMaxBytes = 50 * 1024 * 1024;
const globalMaxItems = 200;
const globalMaxBytes = 256 * 1024 * 1024;
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.trim() === value &&
  value.length > 0 &&
  value.length <= max &&
  !Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });

function dimensionsAllowed(width: number, height: number): boolean {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= maxDimension &&
    height <= maxDimension &&
    width * height <= maxPixels
  );
}

function allowedSignature(bytes: Buffer): ImageFormat | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return 'png';
  }
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'jpeg';
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

// Entrada binária interna, sem caminho, URL, extensão ou MIME fornecidos pelo cliente.
// Usar o decodificador já fixado no lockfile; falhar fechado se indisponível.
export async function normalizePrivateImage(bytes: unknown): Promise<NormalizedImage | null> {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > maxBytes) return null;
  const signature = allowedSignature(bytes);
  if (!signature) return null;
  try {
    const image = sharp(bytes, { limitInputPixels: maxPixels, failOn: 'warning' });
    const metadata = await image.metadata();
    if (
      metadata.format !== signature ||
      (metadata.pages ?? 1) !== 1 ||
      !dimensionsAllowed(metadata.width, metadata.height)
    ) {
      return null;
    }
    const { data, info } = await image
      .rotate()
      .toColourspace('srgb')
      .png()
      .timeout({ seconds: 5 })
      .toBuffer({ resolveWithObject: true });
    if (
      info.format !== 'png' ||
      !dimensionsAllowed(info.width, info.height) ||
      data.length === 0 ||
      data.length > maxBytes
    ) {
      return null;
    }
    return {
      bytes: data,
      width: info.width,
      height: info.height,
      digest: createHash('sha256').update(data).digest(),
    };
  } catch {
    return null;
  }
}

const failure = (status: Failure['status'], error: Failure['body']['error']): Failure => ({
  status,
  body: { error },
});
type IngestResult = { status: 200 | 201; body: MediaProjection } | Failure | false;

function project(id: number, image: NormalizedImage): MediaProjection {
  return {
    id,
    status: 'published',
    rights: 'authorized',
    mimeType: 'image/png',
    width: image.width,
    height: image.height,
    size: image.bytes.length,
    sha256: image.digest.toString('hex'),
  };
}

// Somente callback da autoridade MFA transacional, que serializa o usuário.
// Disponível no catálogo após validação; não serve o arquivo na internet.
export async function ingestPrivateMedia(
  client: Client,
  actor: Actor,
  input: unknown,
): Promise<IngestResult> {
  if (!permitsNativeAction(actor, 'media.ingest')) return false;
  if (
    !isRow(input) ||
    Object.keys(input).sort().join(',') !== 'alt,bytes,title' ||
    !text(input.title, 300) ||
    !text(input.alt, 500)
  ) {
    return failure(400, 'invalid_media');
  }
  const image = await normalizePrivateImage(input.bytes);
  if (!image) return failure(400, 'invalid_media');
  const prior = await client.query(
    `SELECT m.id, m.title, m.alt, m.rights, m._status, m.mime_type,
      m.width = $3 AND m.height = $4 AND m.filesize = $5 AS matching_metadata,
      octet_length(b.bytes) AS size
    FROM ntc_security.media_blobs b JOIN public.media m ON m.id = b.media_id
    WHERE b.owner_id = $1 AND b.digest = $2 AND m.owner_id = b.owner_id
    FOR UPDATE OF m`,
    [actor.id, image.digest, image.width, image.height, image.bytes.length],
  );
  if (prior.rowCount === 1) {
    const row = prior.rows[0];
    if (prior.rows.length !== 1 || !isRow(row) || !validReferenceId(row.id)) {
      throw new Error('Identidade de mídia incompatível.');
    }
    if (
      row.title !== input.title ||
      row.alt !== input.alt ||
      row.rights !== 'authorized' ||
      row._status !== 'published' ||
      row.mime_type !== 'image/png' ||
      row.matching_metadata !== true ||
      row.size !== image.bytes.length
    ) {
      return failure(409, 'conflict');
    }
    return { status: 200, body: project(row.id, image) };
  }
  if (prior.rowCount !== 0 || prior.rows.length !== 0)
    throw new Error('Identidade de mídia incompatível.');
  // A autoridade MFA mantém o lock global do bootstrap até o commit.
  // Contar os bytes reais, inclusive mídias restritas; repetições não consomem cota.
  const capacity = await client.query(
    `SELECT count(*)::int AS total_items,
      COALESCE(sum(octet_length(bytes)), 0)::bigint AS total_bytes,
      count(*) FILTER (WHERE owner_id = $1)::int AS owner_items,
      COALESCE(sum(octet_length(bytes)) FILTER (WHERE owner_id = $1), 0)::bigint AS owner_bytes
    FROM ntc_security.media_blobs`,
    [actor.id],
  );
  const usage = capacity.rows[0];
  if (
    capacity.rowCount !== 1 ||
    capacity.rows.length !== 1 ||
    !isRow(usage) ||
    !nonnegativeInteger(usage.owner_items) ||
    !nonnegativeInteger(usage.total_items)
  ) {
    throw new Error('Cota de mídia incompatível.');
  }
  const ownerBytes = byteCount(usage.owner_bytes);
  const totalBytes = byteCount(usage.total_bytes);
  if (ownerBytes === null || totalBytes === null) throw new Error('Cota de mídia incompatível.');
  const bytes = BigInt(image.bytes.length);
  if (
    usage.owner_items >= ownerMaxItems ||
    ownerBytes + bytes > BigInt(ownerMaxBytes) ||
    usage.total_items >= globalMaxItems ||
    totalBytes + bytes > BigInt(globalMaxBytes)
  ) {
    return failure(409, 'media_quota');
  }
  const filename = randomUUID() + '.png';
  const created = await client.query(
    `INSERT INTO public.media
      (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
    VALUES ($1, $2, $3, 'authorized', 'published', $4, 'image/png', $5, $6, $7)
    RETURNING id`,
    [actor.id, input.title, input.alt, filename, image.bytes.length, image.width, image.height],
  );
  const row = created.rows[0];
  if (
    created.rowCount !== 1 ||
    created.rows.length !== 1 ||
    !isRow(row) ||
    !validReferenceId(row.id)
  ) {
    throw new Error('Registro de mídia não confirmado.');
  }
  const stored = await client.query(
    `INSERT INTO ntc_security.media_blobs (media_id, owner_id, digest, bytes)
    VALUES ($1, $2, $3, $4)`,
    [row.id, actor.id, image.digest, image.bytes],
  );
  if (stored.rowCount !== 1) throw new Error('Binário de mídia não confirmado.');
  await auditSecurity(client, 'media.ingest', 'accepted', actor.id, row.id);
  return { status: 201, body: project(row.id, image) };
}
