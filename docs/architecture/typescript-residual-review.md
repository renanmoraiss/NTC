# TS04.A — Inventário residual de JavaScript

A conversão alcançou os 48 módulos candidatos do inventário inicial. Este levantamento usa a árvore `695f13607273da8c8961c21b5f9841d47f7fd478` do commit `aeed4a5d428768fd4e84726721e3dd847b9af29c`, com seis jobs aprovados e sete artefatos disponíveis na segunda tentativa pós-merge. [Inventário inicial](typescript-inventory.json) · [CI da base](https://github.com/renanmoraiss/NTC/actions/runs/50376343144/attempts/2)

O [manifesto residual](typescript-residual-inventory.json) registra **210 arquivos JavaScript**, dos quais **140 têm uso identificado no CI** e **70 ficam fora das entradas de CI examinadas**. O campo `ci` associa cada fluxo ao caminho do primeiro importador encontrado ou ao próprio arquivo quando ele é um ponto de entrada. O campo `local` registra comandos locais, montagens de prova ou referências históricas identificadas. Os encaminhamentos do manifesto são propostas para revisão por caminho.

| Domínio                       | JavaScript | TypeScript |
| ----------------------------- | ---------: | ---------: |
| `experiments/cms-admin`       |         18 |          3 |
| `experiments/cms-authority`   |          6 |          0 |
| `experiments/cms-content`     |          3 |          2 |
| `experiments/cms-foundation`  |          4 |          3 |
| `experiments/cms-identity`    |         42 |         18 |
| `experiments/cms-migration`   |         85 |          5 |
| `experiments/cms-native-next` |         28 |         36 |
| `scripts`                     |         23 |          0 |
| `web`                         |          1 |        101 |
| **Total**                     |    **210** |    **168** |

Dos 238 caminhos JavaScript do inventário inicial, 190 permanecem e 48 deram lugar a módulos TypeScript. Outros 20 caminhos JavaScript foram adicionados desde aquela base. O manifesto registra os usos atuais, independentemente da classificação inicial.

## Aplicação, provas e ferramentas

| Grupo do manifesto       | Arquivos | Uso observado e encaminhamento                                                                                                                                                                       |
| ------------------------ | -------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `painelNativo`           |        2 | O mapa de imports manual e `next.config.mjs` participam da execução da fixture Next. Converter o mapa primeiro e validar a compatibilidade da configuração em entrega própria.                       |
| `painelAnterior`         |       10 | Rotas, layout, proxy e configuração usados na prova HTTP do painel anterior. Qualquer conversão ou substituição deve conservar a evidência desse job.                                                |
| `mapaPainelAnterior`     |        1 | O mapa inicial é copiado. A prova HTTP roda `generate:importmap` e confirma a presença dos quatro componentes de marca no arquivo gerado. É candidato a exceção técnica.                             |
| `configuracaoFoundation` |        1 | O CLI do Payload e as provas de persistência da foundation original carregam `payload.config.js`. A conversão exige comprovar a execução das migrations e dos smokes com a configuração tipada.      |
| `codigoHistoricoEmProva` |       12 | Implementações da linha anterior de identidade e autoridade ainda importadas por testes obrigatórios, inclusive o cenário de concorrência. Arquivamento exige prova substituta equivalente.          |
| `provasCI`               |       85 | Testes, executores e auxiliares de teste ativos. Rever conversão por domínio, preservando os cenários que eles exercitam.                                                                            |
| `migracaoEmCI`           |       13 | Módulos usados em provas obrigatórias. Sete deles participam da preparação ou da comprovação de proveniência no Next integrado. Tipar em lotes por contrato e comparar os resultados e fingerprints. |
| `automacaoCI`            |       15 | Preparação de fixtures, auditoria, guarda de workflows, qualidade e relatórios. Rever as exceções técnicas por caminho.                                                                              |
| `configuracaoSite`       |        1 | O único JavaScript versionado em `web` é a configuração ESLint usada no lint do workspace.                                                                                                           |
| `testesLocais`           |       23 | Testes de migração com execução local identificada. Rever quais devem entrar no CI do fluxo definitivo.                                                                                              |
| `migracaoLocal`          |       34 | CLIs, bibliotecas, revisão e provas descartáveis sem entrada no workflow examinado. Dar prioridade aos módulos reaproveitados.                                                                       |
| `provasFixadas`          |       11 | Preparadores e módulos das provas de lote, mídia e proveniência vinculados a revisões ou insumos revisados. Preservar hashes, migrations e evidências antes de substituir uma prova.                 |
| `provaHistorica`         |        2 | Executor e implementação de importação com referência entre si. A revisão das entradas atuais e preparadores examinados deixou a execução histórica por confirmar antes de propor arquivamento.      |

O mapa do painel nativo é importado pelo layout e pela página administrativa. A configuração do Payload usa `autoGenerate: false`, e o histórico Git registra edições explícitas do mapa com os componentes compartilhados. A primeira conversão indicada por este inventário é tipar esse mapa com o contrato do Payload e repetir o fluxo autenticado no Chromium. O mapa do painel anterior tem outro ciclo de vida, com geração explícita no CI. [Layout nativo](../../experiments/cms-native-next/app/ntc-native-admin/layout.tsx) · [Configuração Payload nativa](../../experiments/cms-native-next/native-admin-config.mts) · [Prova HTTP anterior](../../scripts/ci/cms-admin-http.sh)

## Cobertura estrita e limites da leitura

- O site tem `strict`, `noUncheckedIndexedAccess` e `allowJs: false`. O CI verifica o typecheck e o build do workspace público em Linux e Windows. [Configuração do site](../../web/tsconfig.json) · [Workflow](../../.github/workflows/ci.yml)
- Os contratos do CMS no checkout e os contratos oficiais na foundation preparada também usam `strict` e `allowJs: false`. Os jobs Windows e CMS Foundation executam explicitamente a checagem com os tipos oficiais do Payload. [Contratos Node](../../experiments/cms-content/tsconfig.contracts.json) · [Contratos Payload](../../experiments/cms-foundation/tsconfig.payload-contracts.json) · [Workflow](../../.github/workflows/ci.yml)
- A configuração Next da fixture herda `strict`, aceita JavaScript e deixa `checkJs` no padrão desabilitado. O `tsc --listFilesOnly` incluiu sete módulos próprios em JavaScript, o mapa manual e seis dependências da evidência de migração. Estar listado no programa do compilador indica alcance a partir do TypeScript. A checagem estrita dos corpos JavaScript segue pendente. A prova integrada sobe o painel com `next dev`. O build Next/Payload do CMS ainda integra os critérios da TS04. [Configuração Next](../../experiments/cms-native-next/tsconfig.template.json) · [Prova de persistência](../../scripts/ci/cms-persistence.sh)
- A fixture HTTP anterior está organizada com `jsconfig.json`. O `tsconfig.json` separado da foundation original atende a migration e permite JavaScript. A verificação estrita desses pontos de entrada segue pendente. [Configuração do painel anterior](../../experiments/cms-admin/jsconfig.json) · [Configuração de migrations](../../experiments/cms-foundation/tsconfig.json)

## Reprodução da contagem e da revisão

A contagem percorre os blobs versionados do commit base com extensões `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts` e `.cts`. Cada caminho JavaScript aparece uma vez no manifesto. A comparação de caminhos usa o inventário inicial como referência histórica.

```bash
git ls-tree -r --name-only aeed4a5d428768fd4e84726721e3dd847b9af29c |
  rg '\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$'

node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const inventory = JSON.parse(readFileSync('docs/architecture/typescript-residual-inventory.json', 'utf8'));
const paths = execFileSync('git', ['ls-tree', '-r', '--name-only', inventory.base.commit], {
  encoding: 'utf8',
}).trimEnd().split('\n');
const entries = Object.values(inventory.grupos).flatMap(group => group.arquivos);
assert.deepEqual(entries.map(entry => entry.caminho).sort(), paths.filter(path => /\.(js|jsx|mjs|cjs)$/.test(path)).sort());
assert.equal(entries.length, inventory.totais.javascript);
assert.equal(paths.filter(path => /\.(ts|tsx|mts|cts)$/.test(path)).length, inventory.totais.typescript);
assert.equal(entries.filter(entry => entry.ci).length, inventory.totais.comUsoIdentificadoNoCI);
assert.equal(entries.filter(entry => !entry.ci).length, inventory.totais.foraDasEntradasDoCIExaminadas);
for (const entry of entries) {
  for (const flow of [...Object.keys(entry.ci ?? {}), ...(entry.local ?? [])]) {
    assert.ok(Object.hasOwn(inventory.fluxos, flow), flow);
  }
}
JS
```

A revisão seguiu os comandos do workflow, os scripts de `package.json` e os pontos de entrada do Next e do Payload. As duas fixtures foram preparadas em uma cópia da árvore base. As cópias foram relacionadas às fontes pelo conteúdo para resolver imports a partir dos caminhos reais das fixtures. Foram rastreados imports, reexportações, `require()` e imports dinâmicos com caminho literal. A geração do mapa anterior e os pontos de entrada chamados por scripts shell foram conferidos nos comandos que os acionam.

Essa evidência descreve alcance estático e entradas documentadas. Imports construídos em execução, leitura de fontes por testes e provas locais com checagens de revisão exigem inspeção própria. Nas provas fixadas, a classificação identifica o insumo e seu preparador. A execução na `main` pode depender das revisões e hashes exigidos por esses scripts. Os números da coluna de CI incluem código executado apenas por testes, preparação e formatação informativa.

A TS04 permanece aberta para conversões residuais, revisão das exceções por caminho, cobertura estrita do código ativo e homologação da revisão exata. A fase 08 depende da TS04, dos bloqueios da auditoria e do fechamento de R04–R06. [Roadmap](ntc-cms-roadmap.md) · [Matriz de remediação](cms-audit-remediation.md)

## TS04.C.2 — revisão após o build da fixture integrada

A base revisada é `ce81eebf7bc2dd32af429bfa42289831282d7a83`, árvore `491d6d1cc3866ebaabedfc8fcc5fe1f0b3d60b8f`. O CI pós-merge aprovou os seis jobs e disponibilizou os sete artefatos. O log da CMS Foundation confirmou o build Next/Payload, a execução da prova integrada e o descarte do banco. [CI da base](https://github.com/renanmoraiss/NTC/actions/runs/50447419926) · [CMS Foundation](https://github.com/renanmoraiss/NTC/actions/runs/50447419926/job/155657573276)

As duas fixtures foram preparadas a partir dessa árvore. A revisão repetiu o rastreamento dos pontos de entrada do manifesto, incluindo a resolução de `@payload-config` no painel anterior. Os oito caminhos convertidos desde a TS04.A são as únicas diferenças na lista de arquivos JavaScript. Os 202 caminhos restantes mantêm os mesmos fluxos identificados no manifesto. A leitura é estática e inclui testes, preparação de fixtures e ferramentas. A execução de imports dinâmicos e de montagens históricas depende dos respectivos contratos e revisões.

| Grupo do manifesto                                        | JavaScript | Com uso identificado no CI |
| --------------------------------------------------------- | ---------: | -------------------------: |
| Painel anterior                                           |         10 |                         10 |
| Mapa inicial do painel anterior                           |          1 |                          1 |
| Configuração da foundation original                       |          1 |                          1 |
| Implementações históricas usadas em provas                |         12 |                         12 |
| Testes, executores e auxiliares de CI                     |         85 |                         85 |
| Módulos de migração com uso em CI                         |          7 |                          7 |
| Automação de CI                                           |         15 |                         15 |
| Configuração ESLint do site                               |          1 |                          1 |
| Testes locais de migração                                 |         23 |                          0 |
| Ferramentas e revisão local de migração                   |         34 |                          0 |
| Provas locais com insumos fixados                         |         11 |                          0 |
| Implementação e executor da prova histórica de importação |          2 |                          0 |
| **Total**                                                 |    **202** |                    **132** |

### Código de aplicação, configuração e provas

| Caminhos                                                                                                                                                                   | Uso verificado                                                                                            | Trabalho restante                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `experiments/cms-foundation/payload.config.js`                                                                                                                             | O CLI vinculado à foundation aplica e consulta a migration original. Os smokes usam a mesma configuração. | Converter para `payload.config.ts`, incluir no typecheck estrito e verificar migrations e persistência. Em cópia local, o CLI fixado encontrou as duas extensões automaticamente e gerou tipos idênticos byte a byte. |
| `experiments/cms-admin/app/(payload)/layout.jsx`, `admin/[[...segments]]/page.jsx`, `admin/[[...segments]]/not-found.jsx` e `api/[...slug]/route.js` sob o mesmo diretório | Quatro entradas do App Router do painel anterior, exercitadas pela prova HTTP.                            | Tipar a apresentação e a rota HTTP ou substituir a prova com cobertura equivalente. O `jsconfig.json` vigente resolve o alias da configuração do Payload.                                                             |
| `experiments/cms-admin/next.config.mjs`, `payload.config.js` e `proxy.js` no mesmo diretório                                                                               | Configuração do servidor, configuração do Payload e fronteira HTTP do painel anterior.                    | Tipar os pontos de entrada e comprovar compatibilidade do CLI e do Next.                                                                                                                                              |
| `experiments/cms-admin/environment.mjs`, `payload-cli.mjs` e `start-admin.mjs` no mesmo diretório                                                                          | Validação do ambiente, execução dos comandos permitidos do Payload e inicialização do painel anterior.    | Reavaliar junto às configurações que esses módulos carregam, preservando os testes de ambiente e o fluxo HTTP.                                                                                                        |

O site público e a aplicação Next nativa da fixture chegam aos seus pontos de entrada por fontes próprias em TypeScript. As listas do compilador para a fixture Next e os contratos oficiais do Payload têm zero fontes JavaScript próprias. A fixture integrada copia JavaScript também para provas executadas por Node. `native-content-setup-ci.mjs`, por exemplo, importa `provenance-proof.mjs` ao preparar a coleção de proveniência antes do build. Os seis outros módulos de migração com JavaScript identificado no CI entram pelo `check`, principalmente pela revisão de compatibilidade de rascunhos. [Preparador](../../scripts/prepare-cms-foundation.mjs) · [Setup integrado](../../experiments/cms-native-next/native-content-setup-ci.mjs) · [Prova HTTP do painel anterior](../../scripts/ci/cms-admin-http.sh)

Os 12 módulos históricos de identidade e autoridade continuam ligados às provas obrigatórias de autorização e concorrência. O inventário conserva essas dependências até existir cobertura equivalente ou conversão homologada. Nos 70 caminhos fora das entradas de CI examinadas, o manifesto mantém as referências das ferramentas locais e das provas fixadas. Os executores de importação atômica, relações e importação nativa selecionam checkouts históricos para suas provas. [Prova atômica](../../scripts/ci/cms-atomic-import-proof-local.sh) · [Prova de relações](../../scripts/ci/cms-relation-proof-local.sh) · [Prova de importação nativa](../../scripts/ci/cms-native-import-local.sh)

### Candidatos a exceção técnica

| Caminho                                                  | Motivo e evidência                                                                                                                                                                                                    | Situação                                                                                                                                                       |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `experiments/cms-admin/app/(payload)/admin/importMap.js` | Mapa inicial que o preparador copia e o Payload reescreve com `generate:importmap`. Em cópia descartável, duas execuções produziram a mesma saída, com os quatro componentes institucionais que o CI também verifica. | Exceção proposta para esse arquivo. [Prova de autenticação](../../experiments/cms-admin/ci-auth-smoke.mjs)                                                     |
| `web/eslint.config.mjs`                                  | Configuração do linter usada pelo workspace público. O lint a carrega em Linux e Windows, e as entradas do site são verificadas pelo programa estrito.                                                                | Exceção proposta para essa configuração de ferramenta. [Configuração ESLint](../../web/eslint.config.mjs) · [Configuração TypeScript](../../web/tsconfig.json) |

As propostas ainda dependem de decisão do mantenedor. Os 15 scripts de automação seguem avaliados por caminho no manifesto, sem exceção coletiva. A TS04 segue aberta para a conversão dos pontos ativos restantes, a decisão sobre as exceções e a auditoria do commit final.

### Recontagem da árvore revisada

```bash
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const revision = 'ce81eebf7bc2dd32af429bfa42289831282d7a83';
const inventory = JSON.parse(readFileSync('docs/architecture/typescript-residual-inventory.json'));
const tree = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', revision], {
  encoding: 'utf8',
}).split('\0');
const entries = Object.values(inventory.grupos).flatMap(group => group.arquivos);
const current = new Set(tree.filter(path => /\.(js|jsx|mjs|cjs)$/.test(path)));
const residual = entries.filter(entry => current.has(entry.caminho));
assert.deepEqual(residual.map(entry => entry.caminho).sort(), [...current].sort());
assert.equal(entries.length - residual.length, 8);
assert.equal(current.size, 202);
assert.equal(residual.filter(entry => entry.ci).length, 132);
assert.equal(tree.filter(path => /\.(ts|tsx|mts|cts)$/.test(path)).length, 176);
JS
```
