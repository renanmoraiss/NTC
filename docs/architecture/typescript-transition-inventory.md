# TS01 — inventário inicial e estratégia de padronização

## Base verificável

Commit `0d1f27ae0b9b06ccb08be0d363f1173efa6fb70f` (PR #173), árvore `21dfa18945a5e968d3761324a1f642f8fd5452c2`, CI 49735080192: seis jobs aprovados, sete artefatos disponíveis. Logs foundation 153210123240 confirmam equivalência da versão, dependências históricas e 39 blocos multibyte. Os artefatos foram conferidos por metadados, não extraídos individualmente.

Inventário de todos os blobs versionados com extensões JS/TS na árvore recursiva não truncada. São **346 arquivos, 108 TypeScript e 238 JavaScript**, não linhas de código, nem medida de progresso de conversão. O arquivo [typescript-inventory.json](typescript-inventory.json) contém um registro por caminho, classificação candidata e totais reproduzíveis. Não inclui .local, node_modules, arquivos gerados não versionados, SQL, YAML, JSON ou CSS.

| Domínio | TS/TSX | JS/JSX/MJS | Total |
| --- | ---: | ---: | ---: |
| `experiments/cms-admin` | 0 | 21 | 21 |
| `experiments/cms-authority` | 0 | 6 | 6 |
| `experiments/cms-content` | 0 | 4 | 4 |
| `experiments/cms-foundation` | 2 | 5 | 7 |
| `experiments/cms-identity` | 0 | 55 | 55 |
| `experiments/cms-migration` | 5 | 85 | 90 |
| `experiments/cms-native-next` | 0 | 38 | 38 |
| `scripts` | 0 | 23 | 23 |
| `web` | 101 | 1 | 102 |
| **Total** | **108** | **238** | **346** |

## Classificação inicial por destino

| Categoria | Arquivos | Tratamento |
| --- | ---: | --- |
| `automation-proof-review` | 8 | Prova/automação de CI: avaliar conversão ou exceção técnica; não reduzir cobertura. |
| `automation-review` | 15 | Automação independente: exceção candidata a manter se justificada; não conter lógica de aplicação. |
| `foundation-proof-review` | 4 | Configuração/prova da fundação histórica: preservar até substituição comprovada; revisar usos ativos. |
| `generated-map-review` | 2 | Import map candidato a gerado: confirmar origem/reprodução antes de exceção; se mantido manualmente, converter. |
| `historical-security-review` | 27 | Experimento de identidade/autoridade anterior: revisar consumidores e cobertura ativa antes de arquivar; não é exceção automática. |
| `integrated-app-convert` | 48 | Código candidato da aplicação integrada: converter se mantido no runtime definitivo, ou remover com cobertura equivalente. |
| `integrated-proof-convert` | 32 | Prova ativa do CMS integrado: migrar junto ao domínio, preservando execução e evidência. |
| `legacy-admin-review` | 14 | Painel anterior: revisar usos, não converter runtime descartado nem remover cobertura antes de substituição. |
| `migration-tool-review` | 78 | Ferramenta/prova de migração: revisar dependências reais; migrar lógica reutilizada e preservar evidência histórica. |
| `shared-migration-contract-convert` | 7 | Contrato de migração compartilhado na fixture integrada: converter se mantido, sem duplicar lógica nem alterar fingerprints. |
| `tool-config-review` | 3 | Configuração de ferramenta: exceção candidata somente se compatibilidade exigir; confirmar individualmente. |
| `typescript-existing` | 101 | TypeScript existente: verificar cobertura e configuração no marco TS02. |
| `typescript-migration` | 7 | Migration TypeScript versionada: preservar histórico, não reescrever. |

A classificação é conservadora por caminho e função aparente; a cópia em preparação não prova execução em produção. `integrated-app-convert` inclui módulos candidatos ainda exclusivamente de fixture, não afirma que cada um será mantido. Nenhum item em revisão é exceção aprovada. A verificação de dependências e de alcance real por importador deve preceder sua conversão ou retirada.

Para reproduzir o conjunto de caminhos da base em PowerShell:
```powershell
git ls-tree -r --name-only 0d1f27ae0b9b06ccb08be0d363f1173efa6fb70f | Where-Object { $_ -cmatch '\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$' }
```
Ou no WSL:
```bash
git ls-tree -r --name-only 0d1f27ae0b9b06ccb08be0d363f1173efa6fb70f | grep -E '\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$'
```
Comparar a lista ordenada ao manifesto, sem recontar os arquivos materializados em .local. Atualizar a base e o inventário por domínio no começo de TS02 e a cada conversão.

## Diagnóstico de configuração

- `web/tsconfig.json`: ES2022, strict, noUncheckedIndexedAccess, noEmit, allowJs false, module esnext/moduleResolution bundler, JSX react-jsx. `web/package.json`: TypeScript 5.9.3, Next 16.4.6, React 19.3.1; typecheck com limpeza de tipos de desenvolvimento, next typegen e tsc --noEmit.
- `experiments/cms-foundation/tsconfig.json`: ES2022, NodeNext, allowJs true, skipLibCheck true; não exige strict nem noEmit. Configuração histórica das migrations, não alterar retroativamente.
- `experiments/cms-foundation/package.template.json`: Payload 3.94.2, Next 16.4.6, React 19.3.1, Node >=24.22.3 <25. TypeScript e tipos de pg não estão declarados como dependências diretas desse template; não depender de resolução transitiva. Conferir lockfiles e declarações antes de alterar dependências.
- `scripts/prepare-cms-foundation.mjs`: copia arquivos de identidade, conteúdo, administração e migração para a fixture .local/cms-foundation/native-next, incluindo dois níveis relativos cms-migration/cms-content. Esse layout é preparação de CI, não localização definitiva de código. `scripts/prepare-cms-admin.mjs` mantém outra preparação para cobertura anterior.
- `native-next/next.config.mjs`: usa withPayload e raiz Turbopack na preparação; preservar fronteiras e headers. O script de persistência exige ausência de tsconfig local na raiz Next experimental antes do boot; TS02 deve modificar esse guard explicitamente com prova substituta, não contorná-lo.
- O site público já tem gate de tipos; a mesma afirmação não vale para todo o CMS. Não há migração de linguagem neste PR.

## Estratégia proposta para TS02–TS04

Separar configuração Next/React (bundler, noEmit) da configuração Node de serviços e testes (NodeNext ou solução equivalente demonstrada). Base comum strict, noUncheckedIndexedAccess, noEmit em verificações, entradas externas unknown, sem any/supressões indiscriminadas. Validar importação ESM, extensões explícitas, testes Node, Next typegen, Payload CLI/migrations, SQL e execução Windows/WSL. Não presumir que o strip de tipos do Node resolve aliases ou TSX. Escolher uma estratégia de execução suportada pelas versões fixadas, com dependências diretas e lockfiles revisados; comprovar numa fatia mínima antes de ampliar.

Ordem proposta:
1. TS02A — configuração comum, toolchain e prova de um contrato puro (sem alterar contrato HTTP, digest ou schema), gate de tipos para o escopo convertido em ambos os sistemas.
2. TS02B — tipos de domínio e Payload, SQL com mapeamento/validação de linhas, identidades e resultados discriminados. Contratos compartilhados por import real, não por cópia.
3. TS03A — rotas/contratos de conteúdo e serviços de domínio; TS03B — identidade/sessão/MFA/RBAC, sem mudar comportamento; TS03C — persistência editorial e mídia; TS03D — painel TSX, APIs e testes ativos. Agrupar arquivos por coesão e comprovar regressão. Conversões de módulos instáveis só após remediação correspondente.
4. TS04 — comparação com inventário atualizado, lista fechada de exceções por caminho e justificativa, nenhuma implementação ativa duplicada, build e typecheck estritos, seis jobs e sete artefatos, revisão independente.

As exceções definitivas ainda não foram aprovadas. SQL/YAML/CSS/JSON não são código JS a converter. Configuração, automação e referências históricas só ficam fora do escopo quando o vínculo com a aplicação definitiva e os testes forem demonstrados. Não retirar teste, relaxar gate, alterar migrations históricas ou misturar alteração funcional com renomeação. Se houver incerteza de compatibilidade, manter código atual até prova substituta. Não abrir fase 08 antes de TS04 e dos bloqueantes R01–R06 reavaliados.

## Estado

TS01 iniciada: inventário completo da árvore versionada e classificação inicial por caminho. Pendentes revisão de alcance/importações, definição final de exceções e homologação TS02 da toolchain. Preparação pode ocorrer em paralelo às remediações; a conversão efetiva de cada domínio respeita a estabilização funcional. Não há deploy, DNS, mudança de aplicação, dependência ou schema nesta entrega.

## TS02A.1 — primeira fatia executável

Base TS01 integrada em 6b1902242e82b50a172be91414afea73b523b5cd, CI 49737968346, seis jobs e sete artefatos disponíveis. Converter o contrato puro editorial-routes.mjs para editorial-routes.mts, com entradas unknown e predicados de tipo, sem alterar regex, aliases, caminhos, mensagens ou comportamento. Remover fonte JS anterior; atualizar imports, preparação foundation/Next, import-proof não pinado e montagem temporária de teste administrativo. Node 24 executa TypeScript apagável em ESM; validar também consumo Next/Turbopack e Payload. Não tocar os preparadores históricos pinados. tsconfig.contracts.json exclusivo da fatia, NodeNext/strict/noUncheckedIndexedAccess/noEmit/erasableSyntaxOnly, usa TypeScript 5.9.3 já declarado no workspace web. O typecheck raiz inclui o CMS após o site, portanto os dois jobs npm run check executam a verificação. Novo teste de entradas unknown, aliases, namespaces e imutabilidade; guard exige script e opções. Não instalar dependências, não alterar tsconfig de migrations ou raiz Next experimental. Inventário TS01 permanece fotografia da base; uma fonte JS convertida, um teste JS novo (ainda ferramenta de prova), revisão de exceções pendente. Não implica tipagem estrita integral do CMS. CI candidato pendente.

## TS02A.2 — contrato estrito de estrutura editorial

TS02A.1 integrada em dccac1e653972e5ede50e666cb06227495d84424, CI 49740573973, seis jobs e sete artefatos; Linux 153228008615 e Windows 153228008518 executaram typecheck CMS, testes de contrato e 102 E2E cada. Segunda fatia: mover validContentLink sem alterar lógica para editorial-routes.mts, reexportar pelo modelo e converter native-draft-structure-contract.mjs para .mts, entradas unknown e tipos discriminados DraftRun/DraftBlock/DraftStructure, mesmos limites e validações. Atualizar consumidores, fixture e revisão; caminho relativo preservado por cópia na preparação. Typecheck estrito inclui dois módulos; testes novos e guard de sintaxe, provas existentes de 32 projeções, browser e persistência mantidas. Predicados destinados à fronteira JSON existente, não nova sanitização de objetos hostis. Sem mudança de schema, dependências, comportamento HTTP ou migrations históricas. CI integral candidato pendente.

## TS02A.3 — contratos de sessão e diagnóstico

TS02A.2 integrada em 72dcb499f870231797cc09696bc4e8b6ce317c4a, CI 49753046823, seis jobs e sete artefatos. Linux 153268916262 e Windows 153268915656 confirmam typecheck CMS, três testes de contrato e 102 E2E cada; foundation 153268916376 confirma HTTP de 39 blocos. Converter leitor do cookie de sessão e diagnóstico seguro para .mts, entradas unknown, saída explícita, mesmo limite de cookie, regex, allowlists, limite de quatro causas e proteção de ciclos. Leitura de campos de erro tipada sem serialização; valores primitivos não são tratados como objetos de erro. Atualizar consumidores e preparador, remover fontes substituídas, ampliar tsconfig estrito e provas obrigatórias em ambos os sistemas. Não alterar autenticação, autorização, duração de sessão, política de logs ou schema. Matriz de autorização e configuração Payload serão tratadas separadamente por alcance em provas históricas. CI integral candidato pendente.

## TS02A.4 — política de acesso e papéis nativos

TS02A.3 integrada em 4aee43b87dbbdaeb7038ed5fce31684173e3952b, CI 49755865288, seis jobs e sete artefatos; Linux 153278401128 e Windows 153278400472 confirmam typecheck, testes de diagnóstico/cookie e 102 E2E cada; foundation 153278401013 confirma prova HTTP de 39 blocos. Extrair a única matriz de autorização de native-identity-boundary.mjs para native-access-policy.mts, tipos NativeRole/NativeAccountState/NativeIdentityId/NativeMfaActor/NativeOwnedResource/NativeAction, entradas unknown e comparações estritas. Arrays de papéis/estados congelados e opções copiadas na configuração; reexportação mantém consumidores existentes. Fronteira Payload segue em JS até tipagem da configuração, sem nova matriz ou alteração intencional de permissão. Preparação foundation/Next, import-proof não pinado e teste temporário administrativo incluem o módulo. Preparadores e provas históricas pinadas permanecem vinculados às revisões originais; scripts locais antigos que copiam manualmente fontes não foram rehomologados para a main atual. Testes de matriz em ambos sistemas e provas anteriores mantidas; não autentica os fatos do ator, não substitui MFA/sessão. Typecheck estrito passa a abranger cinco módulos. Sem dependência ou schema novo. TS02 ainda em andamento; CI candidato pendente.

## TS02A.5 — configuração de identidade e MFA

TS02A.4 integrada em 1b5103e06e74bd42ec80e174e82978dee0dd0bda, CI 49758664156, seis jobs e sete artefatos disponíveis; logs Linux 153287785601 e Windows 153287785245 confirmam typecheck, matriz RBAC e 102 E2E cada; foundation 153287785802 confirma 39 blocos. Converter configurações nativas fechadas de identidade e MFA para .mts, com contrato estrutural explícito, coleção users única, campos discriminados, callbacks deny e opções literais. Preservar valores, ordem, mutabilidade da configuração por instância, reexportação RBAC, temporizações, campos ocultos e saveToJWT false. Atualizar consumidores atuais e preparação não pinada, manter fontes históricas somente nos commits originais. Typecheck estrito passa a abranger sete módulos, testes de configuração sem dependências e provas existentes buildConfig/Payload/PostgreSQL mantidas. Os tipos estruturais locais não são os tipos oficiais do Payload; conformidade estática com o framework fica para TS02B e precisa de toolchain instalada. Preparadores históricos pinados e scripts locais de provas anteriores não foram rehomologados na main atual. Nenhuma mudança intencional de autorização, schema, migration, dependências ou comportamento de autenticação. CI candidato pendente.

## TS02B.1 — conformidade estática com os tipos oficiais do Payload

TS02A.5 integrada em 2c0cc954222975e92e73b60e3583b501e4269d95, CI 49761492219, seis jobs e sete artefatos disponíveis; Linux 153297253520 e Windows 153297253300 confirmam typecheck, testes de identidade/MFA e 102 E2E cada; foundation 153297253377 confirma 39 blocos. Novo contrato exclusivamente de compilação importa tipos de buildConfig e CollectionConfig da instalação real do Payload fixada pelo package-lock da foundation. Compara diretamente o retorno das duas configurações nativas com os tipos oficiais de entrada e coleção, rejeita any/never nos pontos centrais e inclui controles negativos de campo e configuração inválidos. Sem cast, stub ou alias de resolução. Configuração isolada strict/noEmit/NodeNext, skipLibCheck para declarações de terceiros (não exclui a verificação dos tipos usados pelo código próprio). Preparador copia prova e configuração para a mesma instalação isolada; usa tsc já fixado no workspace web, sem alteração de lockfile ou dependências. Novo passo obrigatório após npm ci estrito em CMS foundation Linux e regressão Windows; Windows passa a instalar a mesma foundation isolada, sem iniciar banco ou servidor adicional. Guard exige os dois passos e opções. Verificação anterior de sete módulos e provas reais continuam. Não gera ainda tipos do schema completo nem tipa consultas SQL; TS02B continua aberta. Nenhuma mudança funcional, migrations, deploy ou DNS. CI integral candidato pendente.


## TS02B.2 — contrato de leitura numeric SQL

TS02B.1 integrada em 934623f639d246c2c18c697e847976b863aeb143, CI pós-merge 49779471794: seis jobs aprovados e sete artefatos disponíveis (metadados). Logs Windows 153358650131, quality 153358650274 e foundation 153358650222 confirmam typecheck oficial Payload Linux/Windows, 102 E2E por plataforma e atualização HTTP de 39 blocos multibyte. Correções TS02B.1: união discriminada de campos MFA e omissão de disableLocalStrategy no input oficial (estratégia local habilitada); nenhuma flexibilização do gate. TS02B.2 extrai o parser puro de inteiros positivos seguros lidos como texto SQL, entrada unknown e retorno number|null, reutilizado na proveniência e dimensões/tamanho de mídia. Preserva o limite int32 da referência existente, rejeições de fração/coerção/overflow e motivos de recusa; não muda SQL, limites ou fingerprints. Typecheck estrito e testes obrigatórios nos dois sistemas; preparação copia a fonte .mts. Teste isolado local do novo módulo: 2 testes e tsc strict (Node 22.16.0/TS 5.8.3, não a toolchain fixada). CI integral candidato pendente. Não tipa ainda as linhas completas, valores decimais ou o schema gerado. R04–R06 e TS04 continuam obrigatórios.


## TS02B.3 — fronteira tipada de leitura da proveniência

TS02B.2 integrada em 4dda2ac5aa9697814388eb5551712ae15bbf6920, CI pós-merge 49783961379: seis jobs aprovados, sete artefatos disponíveis por metadados. Logs Windows 153374091290 e quality 153374091520 confirmam parser numeric, guard e 102 E2E por plataforma; foundation 153374091331 confirma typecheck oficial e 39 blocos multibyte. Extrair a implementação única de readAdoptionProvenanceRows para .mts, reexportando pelo caminho anterior. Contrato estrutural mínimo de query, linhas unknown, validação explícita, união discriminada de bloqueio/sucesso com authorized:false e pares unitários normalizados. Preservar consultas parametrizadas, ordem, motivos, limites, fingerprints e prova SQL real anterior. Linhas de retorno malformadas passam a bloquear explicitamente em vez de acesso inseguro. Três testes com cliente simulado integram check obrigatório Linux/Windows; não substituem prova PostgreSQL real. Não tipa o driver inteiro, projeções de dependências ou schema completo. Nenhum endpoint, autorização, migration, dependência, deploy ou DNS. CI integral candidato pendente; R04–R06 e TS04 continuam obrigatórios.


## TS02B.4 — contrato tipado do pin de evidência de adoção

TS02B.3 integrada em e6a3b27e77f39a40eb3b8cd186fcc347ae7ebe42, CI pós-merge 49787069838: seis jobs aprovados, sete artefatos disponíveis por metadados. Logs Windows 153384769997 e quality 153384769844 confirmam três testes do leitor e 102 E2E por plataforma; foundation 153384769723 confirma typecheck oficial, prova de proveniência em SQL real e atualização HTTP de 39 blocos multibyte. Extrair validação de pin para módulo .mts com entrada unknown e retorno AdoptionEvidencePin|null, perfil único compartilhado, snapshot de propriedades de dados sem executar getters. Rejeitar explicitamente propriedades não enumeráveis e digest fora de 64 caracteres; entradas válidas e motivos de bloqueio preservados. Pin continua diagnóstico, sem autorização. Mantém consultas, comparação de digest e prova integrada; não altera schema, dependências, migrations, permissões, endpoints, deploy ou DNS. Três testes locais isolados aprovados com Node 22.16.0 e TypeScript 5.8.3 strict; CI com toolchain fixada pendente. R04–R06 e TS04 continuam obrigatórios.


## TS02B.5 — contrato compartilhado de snapshot SQL consistente

TS02B.4 integrada em 353b0a8a211fe915881cfb639b2c5ed6dec1abed, CI pós-merge 49790262285: seis jobs aprovados e sete artefatos disponíveis por metadados. Logs 153395726592 e 153395726812 confirmam três testes do pin e 102 E2E por plataforma; foundation 153395726165 confirma typecheck oficial, proveniência SQL real e 39 blocos multibyte. Centralizar a verificação de isolamento e somente leitura em native-consistent-read.mts, compartilhada por leitor de proveniência, revalidação de adoção e projeção histórica. Mantém SQL, sequência de consultas, motivos de recusa e propagação de erros; rejeita explicitamente linhas ausentes, contagem divergente e tipos inesperados. Não abre transação, não autentica evidência, não autoriza escrita nem substitui locks. Typecheck strict, três testes unitários obrigatórios, guard de integração e preparação; prova PostgreSQL real permanece. Sem alteração de schema, migrations, dependências, permissões, endpoints, deploy ou DNS. Testes locais isolados: Node 22.16.0 e tsc 5.8.3 strict, 3/3; CI integral com versões fixadas pendente. R04–R06 e TS04 continuam obrigatórios.


## TS02B.6 — impressão digital de adoção tipada

TS02B.5 integrada em 1b5e04ed8224d6405d006fb5edff5fb45c2526e4, CI pós-merge 49793675779: seis jobs aprovados, sete artefatos disponíveis por metadados. Logs 153407455075 e 153407454817 confirmam três testes de snapshot, guard e 102 E2E por plataforma; foundation 153407454978 confirma typecheck oficial, proveniência em SQL real e 39 blocos multibyte. Extrair comparação de digests de adoção para native-adoption-digest.mts, com perfil único, contrato de consulta compartilhado, DraftStructure e retorno AdoptionDigestEvidence. Preserva SQL parametrizado, ordem das consultas, serialização, datas literais, perfil e motivos de bloqueio; rejeita explicitamente resultados de digest não textuais, contagem divergente e comprimento inválido. Igualdade não concede autorização. Testes simulados verificam parâmetros, divergência e falhas; não substituem prova PostgreSQL real. Typecheck strict, guard e preparação integrados. Validação local isolada com Node 22.16.0 e tsc 5.8.3: três testes aprovados e compilação strict; CI integral com versões fixadas pendente. Sem mudança de schema, migration, dependências, permissões, endpoints, deploy ou DNS. R04–R06 e TS04 continuam obrigatórios.


## TS02B.7 — leitura da estrutura editorial persistida em TypeScript

TS02B.6 integrada em 01b9c87cf57d348250dcb7b7cf27a1da83a7c2b6, CI pós-merge 49796742253: seis jobs aprovados e sete artefatos disponíveis por metadados. Logs 153418079481 e 153418080091 confirmam três testes de digest e 102 E2E por plataforma; foundation 153418080095 confirma typecheck oficial, proveniência em SQL real e atualização de 39 blocos multibyte. Extrair readDraftStructure para native-draft-structure-reader.mts; preservar importação e reexportação anteriores, consultas e parâmetros, ordem, caminhos de versão, limites, nulidade e validação integral de DraftStructure. Linhas externas unknown, projeção sem casts, rejeição explícita de linhas malformadas, ordem não inteira e identificadores aninhados de tipo inválido. Mantém gravação, direitos, revisão, permissões e provas SQL reais; não altera schema, migrations, dependências, endpoints, deploy ou DNS. Typecheck strict, três testes isolados com Node 22.16.0 e tsc 5.8.3 aprovados; validação com toolchain oficial e integração integral pendentes no CI. TS02B ainda em andamento; R04–R06 e TS04 continuam obrigatórios.


## TS02B.8 — diagnóstico de adoção integralmente tipado

TS02B.7 integrada em 266fff598ff198037742db5f166955454f70d429, CI pós-merge 49801109848: seis jobs aprovados e sete artefatos disponíveis por metadados. Logs 153433210502 e 153433210613 confirmam três testes de leitura editorial e 102 E2E por plataforma; foundation 153433210119 confirma typecheck oficial, proveniência SQL real e 39 blocos multibyte. Converter native-adoption-preflight.mjs em .mts, com entradas unknown, contrato de query, resultados e motivos explícitos, reuse direto dos contratos de URL, leitura, digest, pin e snapshot. Manter isDeepStrictEqual do Node com @types/node 24.19.2 já declarado e fixado no lockfile raiz; nenhum pacote novo. Preservar consultas, motivos e ordem para registros válidos; bloquear explicitamente linhas malformadas, identidade de revisão inválida e indicador de igualdade escalar não booleano verdadeiro. Sem autorização, escrita, schema, migrations, endpoints, deploy ou DNS. Testes simulados e typecheck obrigatório mantêm provas reais. CI integral candidato pendente; R04–R06 e TS04 continuam obrigatórios.


## TS02B.9 — gravação e verificação da estrutura editorial tipadas

TS02B.8 integrada em 1d5699ed8f920cdac88a8d988d86aecf98c23982, CI pós-merge 49805017663: seis jobs aprovados, sete artefatos disponíveis por metadados. Logs 153446726386 e 153446726399 confirmam diagnóstico tipado e 102 E2E por plataforma; foundation 153446726370 confirma typecheck oficial, proveniência SQL real e 39 blocos multibyte. Extrair writeDraftStructure e currentDraftStructure para native-draft-structure-writer.mts, reexportar pelos caminhos anteriores e reutilizar leitor tipado. Contrato de consulta e tabelas internas, parâmetros e resultados explícitos, pares base/versão, validação de IDs de entrada e retornados, releitura obrigatória. Mantém ordem das operações, UUID, SQL parametrizado, caminhos e categorias, não remove versões antigas; entradas e retornos SQL malformados são recusados explicitamente. Transação, autorização e rollback continuam sob responsabilidade do chamador. Não altera elegibilidade de mídia, direitos, schema, migrations, dependências, endpoints, deploy ou DNS. Typecheck estrito, testes obrigatórios e preparação integrados. Validação isolada Node 22.16.0, tsc 5.8.3 e tipos Node locais: seis testes aprovados (três novos, três regressões do leitor); CI integral e prova PostgreSQL real do candidato pendentes. TS02B não encerrada; R04–R06 e TS04 continuam obrigatórios.


## TS02B.10 — referências editoriais e catálogo de mídia tipados

TS02B.9 integrada em eda2fc75857d6c61bea1197232161895f33da234, CI pós-merge 49808634699: seis jobs aprovados e sete artefatos disponíveis por metadados. Logs 153459428524 e 153459428658 confirmam três testes de gravação e 102 E2E por plataforma; foundation 153459428753 confirma typecheck oficial, proveniência SQL real e atualização de 39 blocos multibyte. Converter native-draft-structure.mjs em .mts, incluindo catálogo, referências, prova de mídia gerenciada e diagnóstico de reparação; preservar reexportações de leitor e gravador. Tipar consultas, estruturas e resultados, validar identidade exata além da contagem, digest hexadecimal e ordenação do cursor; recusar linhas malformadas. Mantém consultas, parâmetros, filtros de propriedade, direitos, locks, posições e revalidação; não concede nova autorização. Atualiza consumidores, preparação, guard e typecheck. Sem mudança em schema, migrations, dependências, endpoints, deploy ou DNS. Validação isolada Node 22.16.0, tsc 5.8.3, @types/node 25.1.0: compilação strict e 10 testes aprovados (quatro novos, seis regressões de leitor/gravador); CI integral com versões fixadas e PostgreSQL real candidato pendentes. R04–R06 e TS04 continuam obrigatórios; TS02B ainda em andamento.


## TS02B.11 — fronteira SQL tipada de dependências históricas

TS02B.10 integrada em 181af51ab6b710991e1851436266fb43322fdd9a, CI pós-merge 49812045830: seis jobs aprovados, sete artefatos disponíveis por metadados. Logs 153471397540 e 153471397595 confirmam quatro testes editoriais e 102 E2E por plataforma; foundation 153471397624 confirma typecheck oficial, proveniência SQL real e 39 blocos multibyte. Extrair indexação reversa de vínculos, indexação de documentos e normalização de numeric de mídia para native-dependency-rows.mts. Linhas unknown, resultado explícito, identidades exatas, rejeição de duplicidades e discrepância de contagem, coordenadas focais finitas no intervalo 0–100, preservação de null e campos históricos. Mantém consultas, ordem, verificações de fingerprints e normalizador semântico existentes; retornos malformados são bloqueados antecipadamente. Sem mudança de schema, migrations, dependências, permissões, endpoints, deploy ou DNS. Validação isolada Node 22.16.0 e tsc 5.8.3: compilação strict e cinco testes (três novos e dois de regressão numeric) aprovados. CI integral e prova PostgreSQL real do candidato pendentes. TS02B continua em andamento; R04–R06 e TS04 obrigatórios.


## TS02B.12 — leitura SQL histórica tipada

TS02B.11 integrada em cba51715cbe3849e609b0fd16ca2ecf1a0622838, CI pós-merge 49815429995: seis jobs aprovados e sete artefatos disponíveis por metadados. Logs 153483316537 e 153483316182 confirmam três testes de dependências e 102 E2E por plataforma; foundation 153483316142 confirma typecheck oficial, proveniência SQL real e 39 blocos multibyte. Extrair leitura SQL histórica para native-import-sql-reader.mts, com linhas unknown, parâmetros, limites e agrupamentos tipados, preservando consultas, ordem, orçamento agregado 4096, nulos, rótulos e identidades aninhadas. Limites continuam provenientes das definições de conteúdo e o normalizador semântico existente permanece obrigatório no consumidor, sem duplicação ou alteração de fingerprints. Recusa discrepâncias de identidade, contagem, ordem, pais e datas inválidas. Isolamento e autorização continuam no chamador; sem alteração de schema, migrations, dependências, permissões, endpoints, deploy ou DNS. Compilação strict e três testes locais aprovados com Node 22.16.0 e tsc 5.8.3, usando cliente simulado. CI integral e PostgreSQL real do candidato pendentes. TS02B continua em andamento; R04–R06 e TS04 obrigatórios.


## Consolidação em branch única — início

PR #191 encerrado sem merge por solicitação do mantenedor. CI 49817506797, jobs 153490638726 (Windows) e 153490639230 (Linux): o teste de sintaxe falhou em node --check native-import-sql-reader.mts, Unexpected identifier 'SqlId'. A verificação de .mts passa a usar stripTypeScriptTypes do Node em modo strip e node --input-type=module --check pelo stdin; .mjs mantém node --check. Typecheck estrito, testes de execução e todos os gates continuam obrigatórios. Validação local Node 22.16.0 reproduziu a falha mesmo com --experimental-strip-types --check e confirmou a alternativa, 3/3 testes do leitor e tsc 5.8.3 strict aprovados. Base main #190 cba51715cbe3849e609b0fd16ca2ecf1a0622838; branch única feat/typescript-standardization. Todos os próximos commits de TS02B–TS04 serão acumulados nessa branch; a abertura do PR de consolidação não constitui aprovação para merge. CI integral pendente; sem deploy ou DNS.


## Consolidação — contratos nativos de segurança

Na mesma branch feat/typescript-standardization: converter native-recovery, native-security-events, native-totp-envelope e native-admission para .mts, entradas externas unknown, retornos explícitos, tipos de contexto/SQL/auditoria, sem alterar formato dos códigos, criptografia, domínio do digest, escopo pseudonimizado, limites, consultas, transações ou política de acesso. Bloquear relógio e contador SQL malformados, preservar rollback e descarte de conexão em resultado incerto. Atualizar consumidores encontrados, cópias da preparação e typecheck. Compilação isolada strict com Node 22.16.0, tsc 5.8.3 e tipos Node locais; quatro novos testes aprovados, inclusive interoperabilidade AES-GCM e falhas de commit/rollback. Provas anteriores mantidas, CI integral pendente. Esta entrega não encerra TS02B, TS03 ou TS04.


## Consolidação — entradas de conta e sessão

Extrair validação de alteração de conta, credenciais de login e formato de token para native-identity-inputs.mts, com entradas unknown, pares campo/valor discriminados, IDs int32 e resultados explícitos. Os consumidores existentes usam o contrato único, sem alterar SQL, locks, autorização, verificação criptográfica do JWT, normalização de email ou limites de comprimento. Dados válidos mantêm o comportamento; valores de propriedades são capturados uma vez. A preparação foundation e Next inclui o módulo e o typecheck strict e três testes integram o gate obrigatório. Compilação isolada e três testes aprovados com Node 22.16.0 e TypeScript 5.8.3. Clonagem integral indisponível por DNS; CI com toolchain oficial, PostgreSQL e provas integradas ainda pendentes. Sem mudança de schema, dependência, migration, deploy ou DNS de produção. Não encerra TS02B–TS04.


## Consolidação — fronteiras SQL de sessão e MFA

Extrair native-mfa-rows.mts para leitura de fator TOTP, sessão MFA e validação da sessão sob lock. Linhas externas unknown, estados pending/active discriminados, bigint seguro em texto ou número, datas, null SQL, contagem e identidade exata. Preservar as consultas existentes, ordem, parâmetros, lock, transações, criptografia, rotação, limites e política de autorização; registros incompatíveis passam a falhar explicitamente. Os consumidores JS ainda não estão integralmente tipados. Preparação foundation/Next, typecheck strict e três testes unitários obrigatórios integrados. Compilação isolada com Node 22.16.0 e tsc 5.8.3 e três testes locais com cliente simulado aprovados. Clonagem integral bloqueada por DNS no ambiente; CI oficial Linux/Windows, PostgreSQL real e regressões integradas pendentes. Não altera schema, migrations, dependências, deploy ou DNS de produção; não encerra TS02B–TS04.


## Consolidação — execução transacional de sessões

Extrair a fila por instância e a execução de transações pg do serviço de sessão para native-session-execution.mts, com callbacks genéricos, cliente e resultados SQL explícitos. Preservar requireClosed antes da fila, autenticação, SQL de identidade/locks, limites e sequência das consultas, commit no mesmo cliente, rollback e descarte diante de resultado incerto. O módulo não concede autenticação nem autorização. Integração com a preparação foundation/Next, typecheck estrito e cinco testes obrigatórios; compilação isolada com TypeScript 5.8.3 e cinco testes locais com Node 22.16.0 aprovados (cliente simulado). A integração com Payload e PostgreSQL real e o CI Linux/Windows ainda não foram executados nesta entrega; clonagem integral bloqueada por DNS do ambiente. Sem alteração de schema, migrations, dependências, deploy ou DNS de produção. Não encerra TS02B–TS04.


## Consolidação — persistência tipada dos fatores MFA

Extrair gravações de inscrição, contador de falhas, ativação, consumo de passo e reinício do contador após recuperação para native-factor-writes.mts. Reutilizar tipos da sessão, fator e cliente SQL, preservar comandos (exceto indentação), parâmetros, prazos, callbacks, locks, confirmação de linhas e proteção contra replay. Validar explicitamente a data e cardinalidade do retorno da inscrição antes de disponibilizar a URI. As funções internas não autenticam nem abrem transação. Preparação foundation/Next, typecheck estrito e quatro testes unitários obrigatórios integrados. Validação isolada com Node 22.16.0 e TypeScript 5.8.3, usando cópias das declarações de tipos existentes e cliente simulado: compilação strict e quatro testes aprovados. Clonagem integral bloqueada por DNS; CI oficial, PostgreSQL real e regressão integrada pendentes. Os serviços consumidores ainda permanecem em JS. Sem alteração de schema, migrations, dependências, deploy ou DNS de produção; não encerra TS02B–TS04.


## Consolidação — persistência tipada de recuperação e sessões MFA

Extrair native-mfa-session-writes.mts para substituição e consumo dos digests de recuperação, rotação do SID, atualização de atividade e revogação de sessões. Reutilizar o gerador existente e o cliente SQL tipado; preservar comandos, parâmetros, ordem das operações, escopo por conta, expiração, auditoria e responsabilidades do lock e da transação do serviço. Não deslocar emissão do JWT, autorização ou desafio de senha. Preparação foundation/Next, typecheck estrito e quatro testes obrigatórios integrados. Compilação isolada com TypeScript 5.8.3 e quatro testes Node 22.16.0 aprovados, utilizando cópias dos módulos de dependência e cliente simulado. CI oficial Linux/Windows, PostgreSQL real e integração completa pendentes; clonagem integral bloqueada por DNS do ambiente. Sem alteração de schema, migrations, dependências, deploy ou DNS de produção. O serviço consumidor permanece em JS; não encerra TS02B–TS04.


## Consolidação — serviço TOTP tipado

Migrar a orquestração de inscrição, ativação e prova TOTP para native-totp-service.mts, com contratos genéricos de lock, callbacks, fator discriminado, contexto criptográfico e retornos. Manter native-totp-enrollment.mjs como adaptador temporário único para o lock existente e o perfil otplib existente; reexportações e API pública interna preservadas. Não duplicar validações, operações SQL ou criptografia; preservar ordem, limites, bloqueios, proteção contra replay, callbacks e limpeza da seed em finally. Nenhuma dependência do transporte pode selecionar os adaptadores. Preparação foundation/Next, typecheck estrito e cinco testes unitários obrigatórios integrados. Compilação isolada com TypeScript 5.8.3 e cinco testes Node 22.16.0 aprovados, com módulos reais de envelope/linhas/gravações e perfil TOTP/lock/cliente simulados; não substituem prova otplib/Payload/PostgreSQL real. Clonagem integral bloqueada por DNS; CI oficial Linux/Windows e testes integrados pendentes. Sem mudança de schema, migrations, dependências, deploy ou DNS de produção. Adaptador e serviço MFA ainda precisam de conversão; TS02B–TS04 permanecem abertas.


## Consolidação — núcleo do serviço MFA em TypeScript

Migrar a orquestração de desafio de senha, recuperação, rotação, regeneração, autorização e revogação para native-mfa-service-core.mts. Reutilizar contratos tipados de TOTP, persistência, papéis e auditoria, sem duplicar SQL, criptografia ou política. Manter native-mfa-service.mjs como adaptador temporário do lock existente, perfil otplib e assinante JWT do Payload; API interna preservada. A expiração continua limitada pela sessão anterior, a rotação precede a assinatura e o callback de autorização permanece sob o mesmo lock. Preparação foundation/Next, typecheck estrito e seis testes obrigatórios integrados; verificações de dependências acompanham a mudança de local sem retirar as anteriores. Compilação isolada com TypeScript 5.8.3 e seis testes Node 22.16.0 aprovados usando módulos de dependência com hashes conferidos no GitHub, cliente SQL, lock, perfil TOTP e assinante simulados. CI integral e provas reais Payload/otplib/PostgreSQL pendentes; clonagem integral bloqueada por DNS do ambiente. Sem mudança de schema, migrations, dependências, deploy ou DNS de produção. Adaptadores ainda em JS e TS02B–TS04 abertas.


## Consolidação — serviço transacional de contas tipado

Migrar a lógica de changeNativeAccount para native-account-service.mts. Manter o adaptador native-account-transactions.mjs com todas as verificações existentes da fixture e reexportar AccountChangeDenied para preservar identidade do erro. Tipar entrada unknown, cliente SQL (incluindo parâmetro integer[]), resultado e leitura de registros. Preservar SQL parametrizado, lock singleton, revalidação do administrador, proteção do último administrador elegível, revogação, auditoria, commit/rollback e descarte diante de resultado incerto. Nenhuma autoridade MFA é concedida por actorId; não expor o núcleo ao transporte. Preparação foundation/Next, typecheck estrito e seis testes obrigatórios integrados. Compilação isolada TypeScript 5.8.3 com strict/noUncheckedIndexedAccess/erasableSyntaxOnly e seis testes Node 22.16.0 aprovados (cliente simulado). Dependências locais conferidas por hash Git. Clonagem integral bloqueada por resolução DNS de github.com; CI oficial, integração Payload/PostgreSQL e regressões completas ainda pendentes. Sem alteração de schema, migrations, dependências, deploy ou DNS de produção. TS02B–TS04 permanecem abertas.


## Consolidação — orquestração tipada de login, logout e inspeção

Migrar login/logout/inspect para native-session-service.mts com contratos genéricos de transação, autenticação e persistência. Manter o adaptador native-session-transactions.mjs para SQL, Payload, guard da fixture, fila, locks e autenticação JWT nativa. Preservar API interna, identidade de SessionDenied, overrideAccess false, verificação da transação, auditoria e confirmação física pós-commit; inspeção permanece assurance password, sem autorizar mutações. Preparação foundation/Next, typecheck strict e seis testes obrigatórios integrados. Validação isolada efetivamente executada com Node 22.16.0 (strip types) e TypeScript 5.8.3 (strict, noUncheckedIndexedAccess, erasableSyntaxOnly, verbatimModuleSyntax): compilação e 6/6 testes aprovados usando dependências de sessão simuladas e contrato de entrada conferido por hash. A tentativa de acesso Git via terminal falhou por DNS de github.com; integração Payload/PostgreSQL e CI oficial ainda pendentes. Adaptadores JS restantes não encerram TS02B–TS04. Sem mudança de schema, migrations, dependências, deploy ou DNS de produção.


## Consolidação — fronteira de prova de vínculo MFA

Renomear native-mfa-binding-boundary.mjs para native-mfa-binding-boundary.mts, com retorno NativeIdentityBoundary e negação literal false; remover a versão JS, atualizar preparação, importações da prova e dos testes, integrar typecheck estrito e prova de tipos oficiais do Payload. O marcador binding_probe continua sintético, oculto, sem claim JWT e sem autorização. Adicionar os três testes de regressão existentes ao gate obrigatório. Validação local nesta entrega: TypeScript 5.8.3 (strict, noUncheckedIndexedAccess, erasableSyntaxOnly, verbatimModuleSyntax) e Node 22.16.0, 3/3 testes passaram, com módulos dependentes conferidos pelos hashes Git. A tentativa git ls-remote falhou por DNS de github.com; typecheck oficial Payload, CI integral e PostgreSQL real ainda pendentes. Sem mudanças de schema, migrations, deploy ou DNS de produção. Inventário JSON inicial permanece como baseline histórica; TS02B–TS04 não encerradas.


## Consolidação — ambiente foundation e adaptador de contas

Migrar environment.mjs da foundation e native-account-transactions.mjs para .mts, removendo ambos os originais e atualizando os consumidores de runtime e provas. Tipar ProcessEnv, URL e retorno de conexão; manter as restrições de fixture local/CI, credencial descartável e banco autorizado. O adaptador usa contrato estrutural mínimo e delega ao núcleo sem alterar a autoridade, SQL, lock ou transação. A checagem do adaptador ocorre no projeto TypeScript preparado (o ambiente é copiado para a mesma pasta), e a foundation entra no typecheck raiz. Os três testes novos do adaptador entram no npm test da foundation e os 15 testes existentes do ambiente também no gate raiz. Nesta entrega, compilação local isolada TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax passou e 18/18 testes Node 22.16.0 com strip types passaram; os três módulos dependentes foram conferidos pelos hashes Git. git ls-remote falhou por DNS de github.com; CI oficial, instalação Payload, PostgreSQL e integração completa pendentes. Sem alterações de schema, migrations, dependências, deploy ou DNS de produção. Inventário JSON inicial preservado como baseline histórica; TS02B–TS04 permanecem abertas.


## Consolidação — bloqueio transacional de sessão tipado

Extrair o núcleo de withNativeSessionLock para native-session-lock.mts, com cliente/pool, autenticação, callback e retorno genérico tipados. O adaptador preserva a fila, as verificações de ambiente e o autenticador nativo Payload; o núcleo conserva consultas SQL, ordem de lock singleton/autenticação/lock de conta e sessão, validação das linhas, rollback e confirmação de commit no mesmo cliente. Preparação foundation/Next, typecheck estrito e cinco testes obrigatórios integrados. Compilação TypeScript 5.8.3 com strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 5/5 testes Node 22.16.0 efetivamente executados com cliente SQL e autenticação simulados. Dependências conferidas por hash Git. Acesso ao GitHub e ao registro npm pelo terminal falhou por DNS; instalação de Payload/otplib, homologação PostgreSQL e CI integral permanecem pendentes. Não introduzir declarações de tipos simuladas para dependências externas. O adaptador Payload permanece JS. Sem alterações de schema, migrations, dependências, deploy ou DNS de produção; TS02B–TS04 abertas.


## Consolidação — validação tipada do transporte HTTP

Migrar a lista fechada de rotas, validação de origem/host/cabeçalhos, método, conteúdo JSON, limite em bytes, contratos de entrada e resposta com cabeçalhos de segurança para native-http-request.mts. O adaptador mantém API pública interna, autenticação, admissão, autorização, execução editorial e auditoria, e recusa entradas antes de carregar Payload. Nenhuma validação de transporte concede autoridade. Preparação foundation/Next, typecheck estrito e seis testes obrigatórios integrados; atualização das verificações estáticas para o novo local das regras, sem remover controles. Compilação local TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 6/6 testes Node 22.16.0 efetivamente executados com Request/Response reais e validadores editoriais simulados. A tentativa git ls-remote falhou por DNS de github.com; CI integral, Payload, PostgreSQL e integração HTTP real pendentes. O adaptador ainda permanece JS. Sem alterações de schema, migrations, dependências, deploy ou DNS de produção. TS02B–TS04 abertas.


## Consolidação — leitura editorial tipada

Converter native-content-read.mjs integralmente para native-content-read.mts, sem manter versão JS, preservando a lista fechada de tabelas, SQL parametrizado, paginação de 20 itens, lock FOR SHARE, autoridade MFA e filtros por proprietário. Tipar a entrada externa unknown, projeção de linhas SQL, cliente e resultado; rejeitar linhas incompatíveis antes de devolver conteúdo. Atualizar consumidor Next, preparação e verificação TypeScript da foundation preparada, onde os módulos de identidade são copiados ao mesmo diretório. Adicionar seis testes ao npm test da foundation, com a política de acesso real e SQL simulado. Validação local efetivamente executada: compilação TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 6/6 testes Node 22.16.0; dependências e arquivos testados conferidos por hash Git. git ls-remote falhou por DNS de github.com; CI integral, integração Next/Payload/PostgreSQL e regressões completas pendentes. Não alterar schema, migrations, dependências, deploy ou DNS de produção. Inventário inicial preservado como baseline histórica; TS02B–TS04 permanecem abertas.


## Consolidação — direitos de mídia tipados

Converter native-media-rights.mjs integralmente para .mts, removendo o original e atualizando os consumidores Next/CI, preparação, typecheck da foundation preparada e npm test. Tipar comando discriminado, projeção, cliente SQL, estados e histórico; preservar política MFA, proprietário, revisor, lock, digest, rodada, SQL, auditoria e propagação de falhas ao callback transacional. Acrescentar rejeição de cardinalidade e linhas SQL incompatíveis com conflito 409 antes de gravar. Compilação local TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 6/6 testes Node 22.16.0 executados com cliente SQL simulado e módulos reais de política e auditoria, conferidos por hash Git. git ls-remote falhou por DNS de github.com; integração real Next/Payload/PostgreSQL e CI integral pendentes. Sem alterações de schema, migrations, dependências, deploy ou DNS de produção. TS02B–TS04 permanecem abertas.


## Consolidação — processamento e armazenamento privado de mídia

Converter integralmente native-private-media.mjs para .mts, atualizando consumidores, preparação, typecheck e npm test da foundation. Preservar autorização MFA, assinatura binária, normalização PNG, rotação, remoção de metadados, limites, digest, deduplicação por proprietário, cotas, SQL e auditoria transacional. Rejeitar cardinalidade, identificadores e contadores SQL inválidos antes de gravar, inclusive bigint textual incompatível. Compilação local TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 6/6 testes Node 22.16.0 executados com sharp real 0.34.1 instalado no ambiente, módulos reais de política e auditoria e cliente SQL simulado. O lockfile do projeto fixa sharp 0.35.6, não validado localmente; manter dependências inalteradas e executar prova oficial e integração PostgreSQL/Next/Payload no CI. git ls-remote falhou por DNS de github.com. Sem alterações de schema, migrations, deploy ou DNS de produção. TS02B–TS04 abertas.


## Consolidação — orquestração tipada do upload privado

Migrar a lógica de native-media-upload.mjs para native-media-upload-core.mts, mantendo somente adaptador interno JavaScript de Payload, admissão, cookie, MFA, armazenamento e auditoria. Preservar limites de bytes, tipos, rótulos, prazo de leitura, cancelamento, concorrência de duas transferências, autenticação antes da leitura e nova autorização transacional antes da gravação, sem manter lock durante a transferência. O núcleo não concede autoridade por si só. Integrar preparação Next, typecheck estrito e cinco testes obrigatórios na raiz. Compilação isolada TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 5/5 testes Node 22.16.0 efetivamente executados com Request/Response e streams reais, dependências de autoridade simuladas. git ls-remote falhou por DNS de github.com; CI integral e integração Next/Payload/PostgreSQL ainda pendentes. Sem alterações de schema, migrations, dependências, deploy ou DNS de produção. TS02B–TS04 permanecem abertas.


## Consolidação — contrato dos comandos editoriais em TypeScript

Migrar a validação completa de native-drafts.mjs para native-draft-command.mts com união discriminada DraftCommand, entrada unknown, helpers compartilhados de texto, identificadores, slug e estrutura. Preservar os comandos de criação, atualização, leitura, reparo, revisão, histórico, comparação, restauração, publicação, retirada e session-check. Reutilizar contratos existentes de slug e estrutura; manter reexportação da API anterior, sem validação duplicada. A validação de entrada não comprova estado persistido nem autoridade MFA. Nenhuma consulta SQL, autorização ou fluxo de revisão/publicação foi alterado. Preparação Next, typecheck estrito e seis testes obrigatórios integrados. Compilação isolada TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 6/6 testes Node 22.16.0 executados com contratos reais conferidos por hash Git. git ls-remote falhou por DNS de github.com; CI integral, integração Next/Payload/PostgreSQL e regressões completas ainda pendentes. A lógica transacional de native-drafts.mjs continua JS e precisa de conversão. Sem alteração de schema, migrations, dependências, deploy ou DNS de produção. TS02B–TS04 abertas.


## Consolidação — histórico, projeção e snapshots editoriais em TypeScript

Migrar project, reviewInfo, readHistory, snapshot e pruneDraftVersions para native-draft-history.mts, tipando cliente SQL, projeções e revisão. Preservar as consultas parametrizadas, lock FOR SHARE, janela de dez versões e exclusões que protegem versões ativas, revisões, recibos de publicação e retiradas. Acrescentar rejeição de cardinalidade incompatível em histórico e snapshot. Manter chamadas na mesma transação e a autorização no serviço existente. Preparação Next, typecheck da foundation preparada e seis testes integrados. Compilação local TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 6/6 testes Node 22.16.0 efetivamente executados com política de acesso e contratos reais, cliente SQL simulado. git ls-remote falhou por DNS de github.com; integração PostgreSQL/Payload/Next e CI integral permanecem pendentes. Lógica restante de native-drafts.mjs ainda em JavaScript. Sem alterações de schema, migrations, dependências, deploy ou DNS de produção. TS02B–TS04 abertas.


## Consolidação — evidência e recibos de publicação tipados

Extrair classificação de publicação, leitura de versão de evidência, construção do conteúdo/dependências e gravação dos recibos de publicação/retirada para native-publication-evidence.mts. Preservar perfil jsonb PostgreSQL, SHA-256, comparação das versões, dependências e estados, sem inventar evidência legada. Adicionar validação de cardinalidade, identidade e digest dos resultados SQL. O leitor de estrutura real é fixado pelo serviço, não pelo transporte. Preparação Next, typecheck estrito e seis testes obrigatórios integrados. Validação local: TypeScript 5.8.3 strict/noUncheckedIndexedAccess/erasableSyntaxOnly/verbatimModuleSyntax e 6/6 testes Node 22.16.0 executados com SQL e leitor de estrutura simulados; contratos dependentes e arquivos publicados conferidos por hash Git. git ls-remote falhou por DNS de github.com; cálculo de digest PostgreSQL real, CI integral e regressões Next/Payload/PostgreSQL pendentes. Serviço de rascunhos ainda parcialmente JS. Sem alterações de schema, migrations, dependências, deploy ou DNS de produção. TS02B–TS04 abertas.
