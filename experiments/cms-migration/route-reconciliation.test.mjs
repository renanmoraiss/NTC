import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileRoutes, reconcileReportPhotos } from './route-reconciliation.mjs';

function fixture() {
  return [
    {
      pages: [
        { slug: 'cursos', localPath: '/cursos/', kind: 'page', categorySlugs: [] },
        { slug: 'parceiros', localPath: '/parceiros/', kind: 'page', categorySlugs: [] },
      ],
    },
    {
      labs: [{ slug: 'lab', photos: [{ id: 1 }], equipment: [{ photo: 2 }] }],
      hangarPhotos: [{ id: 1 }],
      common: [{ photo: 3 }],
    },
    [{ filename: 'web/public/images/relatorio-ntc/foto-001.webp' }],
    ['/', '/cursos/', '/parceiros/', '/em-breve/', '/dt_logos/old/'],
    { dt_logos: ['old'] },
  ];
}

test('preserva redirecionamentos e separa rotas complementares', () => {
  const [catalog, infrastructure, , paths, taxonomy] = fixture();
  const report = reconcileRoutes(catalog, infrastructure, paths, taxonomy);
  assert.equal(report.historicalMapped, 5);
  assert.equal(report.issues.length, 0);
  assert.equal(report.routes.find((item) => item.path === '/em-breve/').target, '/cursos/');
  assert.equal(report.routes.find((item) => item.path === '/dt_logos/old/').target, '/parceiros/');
  assert.ok(report.routes.some((item) => item.path === '/laboratorios/lab/'));
});

test('detecta rota desconhecida, duplicação e destino ausente', () => {
  const [catalog, infrastructure, , paths, taxonomy] = fixture();
  catalog.pages.pop();
  paths.push('/cursos/', '//external/', '/unknown/');
  const codes = reconcileRoutes(catalog, infrastructure, paths, taxonomy).issues.map(
    (item) => item.code,
  );
  for (const code of [
    'duplicate-historical-path',
    'invalid-historical-path',
    'unmapped-historical-path',
    'invalid-redirect-target',
  ])
    assert.ok(codes.includes(code));
});

test('contabiliza fotos repetidas sem confundir manifesto com acervo', () => {
  const [, infrastructure, manifest] = fixture();
  const report = reconcileReportPhotos(infrastructure, manifest);
  assert.equal(report.references.length, 4);
  assert.equal(report.uniqueIds, 3);
  assert.equal(report.manifestIds, 1);
  assert.equal(JSON.stringify(report.absentIds), '[2,3]');
});

test('identifica foto inválida sem inventar caminho', () => {
  const [, infrastructure, manifest] = fixture();
  infrastructure.common[0].photo = '../secret';
  const report = reconcileReportPhotos(infrastructure, manifest);
  assert.equal(report.issues[0].code, 'invalid-photo-id');
  assert.equal(report.references.length, 3);
});

test('repetição mantém resultado e fontes intactas', () => {
  const inputs = fixture();
  const before = JSON.stringify(inputs);
  const run = () => [
    reconcileRoutes(inputs[0], inputs[1], inputs[3], inputs[4]),
    reconcileReportPhotos(inputs[1], inputs[2]),
  ];
  assert.equal(JSON.stringify(run()), JSON.stringify(run()));
  assert.equal(JSON.stringify(inputs), before);
});
