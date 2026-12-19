import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { postgresAdapter } from '@payloadcms/db-postgres';
import pg from 'pg';
import { buildConfig, getPayload, type Payload } from 'payload';
import { createContentBoundary, editorialPath } from './content-model.mts';
import {
  isLocalPersistenceAllowed,
  isPersistenceFixtureAllowed,
  readProbeEnvironment,
} from './environment.mts';
import { describeNativeFailure } from './native-auth-diagnostics.mts';

const database = 'ntc_cms_model_poc';
if (
  process.argv.length !== 2 ||
  !isPersistenceFixtureAllowed() ||
  (isLocalPersistenceAllowed()
    ? process.env.NTC_CMS_MODEL_LOCAL !== '1'
    : process.env.NTC_CMS_MODEL_CI !== '1') ||
  process.env.NODE_ENV !== 'development' ||
  process.env.PAYLOAD_DROP_DATABASE ||
  process.env.PAYLOAD_FORCE_DRIZZLE_PUSH ||
  process.env.PAYLOAD_MIGRATING
) {
  throw new Error('Modelagem exclusiva do CI em banco descartável.');
}

const url = new URL(readProbeEnvironment().connectionString);
url.pathname = '/' + database;
const connectionString = url.href;
const secret = randomBytes(32).toString('hex');
type ModelCollection = Exclude<
  ReturnType<typeof createContentBoundary>['collections'][number]['slug'],
  'users'
>;

let payload: Payload | undefined;
let stage = 'banco vazio';

async function open(push: boolean, key: string) {
  const boundary = createContentBoundary();
  const expected = boundary.collections.map((collection) => collection.slug);
  const config = await buildConfig({
    ...boundary,
    secret,
    telemetry: false,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false },
    db: postgresAdapter({
      pool: { connectionString, max: 4, connectionTimeoutMillis: 5000 },
      push,
      disableCreateDatabase: true,
    }),
  });
  config.endpoints = [];
  assert.equal(config.admin.disable, true);
  assert.equal(config.graphQL.disable, true);
  assert.deepEqual(
    config.collections.filter((collection) => collection.auth).map((collection) => collection.slug),
    ['users'],
  );
  for (const slug of expected) {
    const collection = config.collections.find((item) => item.slug === slug);
    assert.ok(collection);
    assert.equal(collection.endpoints, false);
  }
  return getPayload({ config, key });
}

const forbidden = (error: unknown) =>
  error instanceof Error && error.name === 'Forbidden' && 'status' in error && error.status === 403;

try {
  // Antes de push nativo, exigir banco novo e role não privilegiada.
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    const check = await client.query<{ allowed: boolean }>(`
      SELECT current_database() = 'ntc_cms_model_poc'
        AND current_user = 'ntc_cms_poc'
        AND NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public')
        AND NOT EXISTS (
          SELECT 1 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%'
            AND nspname NOT IN ('public', 'information_schema')
        )
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AS allowed
      FROM pg_roles WHERE rolname = current_user
    `);
    assert.equal(check.rows[0]?.allowed, true);
  } finally {
    await client.end();
  }
  const writer = await open(true, 'content-model-write');
  payload = writer;

  stage = 'coleções, relacionamentos e rascunhos';
  const user = await payload.create({
    collection: 'users',
    data: {
      email: 'model-author@example.invalid',
      password: randomBytes(32).toString('hex'),
      role: 'author',
      status: 'active',
    },
    disableVerificationEmail: true,
    overrideAccess: true,
  });
  const owner = user.id;
  // overrideAccess apenas fixture isolada: não constitui autorização de produção.
  const create = (
    collection: ModelCollection,
    data: { slug: string; title: string } & Record<string, unknown>,
  ) =>
    writer.create({
      collection,
      data: { owner, _status: 'published', ...data },
      overrideAccess: true,
      draft: false,
      depth: 0,
    });
  const category = await create('categories', { slug: 'fixture-category', title: 'Categoria' });
  const page = await create('entries', {
    slug: 'fixture-page',
    title: 'Página sintética',
    kind: 'page',
    body: [
      { blockType: 'heading', text: 'Seção', level: 'h2' },
      { blockType: 'paragraph', runs: [{ text: 'Texto & contexto', format: 'plain' }] },
      {
        blockType: 'list',
        style: 'unordered',
        items: [{ runs: [{ text: 'Item sintético', format: 'strong' }] }],
      },
    ],
  });
  const news = await create('entries', {
    slug: 'fixture-news',
    title: 'Notícia sintética',
    kind: 'post',
    categories: [category.id],
    publicationDate: '2026-01-01T00:00:00.000Z',
  });
  const pageSlug: unknown = page.slug;
  assert.ok(typeof pageSlug === 'string');
  assert.equal(editorialPath(pageSlug), '/fixture-page/');
  const service = await create('services', {
    slug: 'fixture-service',
    title: 'Técnica',
    page: page.id,
  });
  const lab = await create('laboratories', {
    slug: 'fixture-lab',
    title: 'Laboratório sintético',
    code: 'LAB',
    services: [service.id],
  });
  const equipment = await create('equipment', {
    slug: 'fixture-equipment',
    title: 'Equipamento sintético',
    laboratory: lab.id,
    brand: 'Fabricante sintético',
    year: 2026,
  });
  const person = await create('people', {
    slug: 'fixture-person',
    title: 'Pessoa sintética',
    membership: 'unverified',
  });
  const partner = await create('partners', {
    slug: 'fixture-partner',
    title: 'Parceiro sintético',
    website: 'https://example.invalid/',
  });
  const publication = await create('publications', {
    slug: 'fixture-publication',
    title: 'Referência sintética',
    people: [person.id],
  });
  const project = await create('projects', {
    slug: 'fixture-project',
    title: 'Projeto sintético',
    people: [person.id],
    partners: [partner.id],
    laboratories: [lab.id],
  });
  assert.equal(equipment.laboratory, lab.id);
  assert.deepEqual(project.people, [person.id]);
  assert.deepEqual(publication.people, [person.id]);
  assert.deepEqual(news.categories, [category.id]);

  stage = 'validação e acesso negado';
  await assert.rejects(create('entries', { slug: pageSlug, title: 'Duplicada', kind: 'post' }));
  await assert.rejects(create('entries', { slug: 'api', title: 'Reservada', kind: 'page' }));
  await assert.rejects(
    create('partners', {
      slug: 'unsafe-link',
      title: 'Link recusado',
      website: 'javascript:alert(1)',
    }),
  );
  const forged = {
    id: owner,
    collection: 'users',
    status: 'active',
    role: 'administrator',
    assurance: 'mfa',
  };
  for (const collection of createContentBoundary().collections.slice(1)) {
    await assert.rejects(
      payload.find({ collection: collection.slug, user: forged, overrideAccess: false }),
      forbidden,
    );
  }
  await assert.rejects(
    payload.update({
      collection: 'entries',
      id: page.id,
      data: { title: 'Alteração não autorizada' },
      user: forged,
      overrideAccess: false,
    }),
    forbidden,
  );

  stage = 'rascunho separado e releitura';
  await payload.update({
    collection: 'entries',
    id: page.id,
    data: { title: 'Rascunho não publicado' },
    draft: true,
    overrideAccess: true,
  });
  const versions = await payload.findVersions({
    collection: 'entries',
    where: { parent: { equals: page.id } },
    overrideAccess: true,
    depth: 0,
  });
  assert.ok(versions.totalDocs >= 2);
  await payload.destroy();
  payload = undefined;
  payload = await open(false, 'content-model-read');
  const published = await payload.findByID({
    collection: 'entries',
    id: page.id,
    draft: false,
    depth: 0,
    overrideAccess: true,
  });
  const draft = await payload.findByID({
    collection: 'entries',
    id: page.id,
    draft: true,
    depth: 0,
    overrideAccess: true,
  });
  assert.equal(published.title, 'Página sintética');
  assert.equal(draft.title, 'Rascunho não publicado');
  assert.equal(published.owner, owner);
  const publishedBody: unknown = published.body;
  assert.ok(Array.isArray(publishedBody));
  const paragraph: unknown = publishedBody[1];
  assert.ok(paragraph && typeof paragraph === 'object' && 'runs' in paragraph);
  assert.ok(Array.isArray(paragraph.runs));
  const firstRun: unknown = paragraph.runs[0];
  assert.ok(firstRun && typeof firstRun === 'object' && 'text' in firstRun);
  assert.equal(firstRun.text, 'Texto & contexto');
  const restoredLab = await payload.findByID({
    collection: 'laboratories',
    id: lab.id,
    depth: 0,
    overrideAccess: true,
  });
  assert.deepEqual(restoredLab.services, [service.id]);
  assert.equal((await payload.find({ collection: 'entries', overrideAccess: true })).totalDocs, 2);
  console.log('OK: fase 04, coleções, relações, versões e acesso fechado em banco separado.');
} catch (error) {
  console.error('Falha na prova de modelagem: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  if (payload) {
    try {
      await payload.destroy();
    } catch (error) {
      console.error('Falha no encerramento: ' + describeNativeFailure(error));
      process.exitCode = 1;
    }
  }
}
