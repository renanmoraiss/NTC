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


## TS02B.12 — leitura tipada da estrutura histórica

TS02B.11 integrada em cba51715cbe3849e609b0fd16ca2ecf1a0622838, CI pós-merge [49815429995](https://github.com/renanmoraiss/NTC/actions/runs/49815429995), seis jobs aprovados e sete artefatos disponíveis por metadados. A foundation 153483316142 confirma dependências históricas, proveniência SQL real e atualização HTTP de 39 blocos multibyte. TS02B.12 move a leitura SQL do documento e das relações para native-historical-document-reader.mts. Tipar as linhas recebidas como unknown e validar identidade, ordem, parentesco, datas e orçamento de leitura. O adaptador de proveniência continua exigindo snapshot consistente e usando o normalizador histórico. A projeção mantém consultas, ordem, nulos, rótulos, IDs lógicos e fingerprints dos registros válidos. Três testes locais aprovados, typecheck estrito e importação da fixture preparada aprovados. A prova PostgreSQL existente permanece no gate e aguarda homologação do candidato. Sem alteração de autorização, schema, migrations ou dependências. R04–R06 e TS04 seguem como pré-requisitos da fase 08.


## TS02B.13 — comparação tipada da revisão histórica

TS02B.12 integrada em 81d90113cc3b7a96d42b5b151f32b48957160236, CI pós-merge [50121437161](https://github.com/renanmoraiss/NTC/actions/runs/50121437161), seis jobs aprovados e sete artefatos disponíveis. A execução confirma 102 E2E por plataforma, fingerprints históricos e persistência real. TS02B.13 converte a comparação de documento e revisão para TypeScript estrito no leitor já preparado pela foundation. Preserva a consulta, o normalizador semântico, os motivos de recusa para linhas válidas e a exigência de snapshot consistente no adaptador. A seleção recusa contagem SQL inconsistente, estado inválido e igualdade temporal que não seja booleana verdadeira. A equivalência continua diagnóstica e retorna authorized:false. Três novos testes cobrem a equivalência projetada, os estados recusados e a propagação de erro do normalizador. R04–R06 e TS04 seguem como pré-requisitos da fase 08.


## TS02B.14 — contrato tipado das relações esperadas

TS02B.13 integrada em 563f1fd1d024f17ca8a46b07629ccd6ead5ea484, CI pós-merge [50126262045](https://github.com/renanmoraiss/NTC/actions/runs/50126262045), seis jobs aprovados e sete artefatos disponíveis. TS02B.14 tipa a reconstrução de categorias, capa e imagens a partir do mapeamento revisado. Preserva ordem, chaves lógicas e físicas, registros usados nos fingerprints, comparação pelo normalizador histórico e motivos de recusa. A preparação rejeita dependências ausentes, excedentes, duplicadas ou de proprietário incompatível. O diagnóstico continua somente leitura e retorna authorized:false. O typecheck, a preparação da foundation, três testes unitários do contrato e a prova PostgreSQL existente integram a homologação. R04–R06 e TS04 continuam como pré-requisitos da fase 08.


## TS02B.15 — leitura administrativa de conteúdo em TypeScript

TS02B.14 integrada em 71504f1f15532d4cf712daaa3661b277dbd3d8bc, CI pós-merge [50130171528](https://github.com/renanmoraiss/NTC/actions/runs/50130171528) com seis jobs aprovados e sete artefatos. TS02B.15 substitui native-content-read.mjs pelo módulo TypeScript estrito, com coleção e cursor tipados, política existente, projeção das linhas SQL recebidas como unknown e contrato de resposta. A fixture mantém o import relativo da política. Preservar consulta, parâmetros, FOR SHARE, filtro de autoria, campos expostos e cursor da página. Três testes cobrem validação, paginação e recusa de consultas ou projeções incompatíveis. A prova de navegador e PostgreSQL existente continua no gate. R04–R06 e TS04 seguem antes da fase 08.

Medição desta entrega contra o manifesto inicial TS01: 9 dos 48 caminhos classificados como aplicação candidata foram substituídos integralmente por arquivos TypeScript de mesmo nome-base (18,75%). Os outros 39 caminhos continuam em JavaScript. Os 32 caminhos originais classificados como provas integradas continuam em JavaScript. O tsc estrito do CMS lista 20 entradas. A contagem acompanha caminhos do inventário original e pode ser reproduzida comparando os blobs da revisão com o manifesto. Extrações parciais são acompanhadas pelo gate estrito; as exceções definitivas e o escopo residual continuam em revisão.


## TS02B.16 — eventos de auditoria em TypeScript

TS02B.15 integrada em 9ec792d65fea43f655c58a380c2adcf184aa4be3, CI pós-merge [50133912064](https://github.com/renanmoraiss/NTC/actions/runs/50133912064) com seis jobs aprovados e sete artefatos. TS02B.16 substitui native-security-events.mjs por TypeScript estrito. Os catálogos existentes definem as uniões de ação e resultado, com validação de entradas unknown e tupla dos cinco parâmetros SQL. Preserva UUID, limites dos IDs, SQL parametrizado, exigência de uma linha gravada e erros anteriores. Atualiza imports dos serviços e da preparação. Os testes existentes passam a integrar o check Linux e Windows, com casos adicionais de tipos inválidos e contagem de inserção. As provas PostgreSQL e HTTP permanecem. R04–R06 e TS04 seguem antes da fase 08.

Medição no mesmo recorte de TS02B.15: 10 de 48 módulos candidatos convertidos integralmente (20,83%), 38 ainda em JavaScript e 21 entradas no typecheck estrito do CMS.


## TS02B.17 — disponibilidade de mídia em TypeScript

TS02B.16 integrada em 118be98fb53f2dec18df576e72cd43a7b3ccb5b0, CI pós-merge [50147161688](https://github.com/renanmoraiss/NTC/actions/runs/50147161688) com seis jobs aprovados e sete artefatos. TS02B.17 substitui native-media-rights.mjs por TypeScript estrito. Os comandos, a projeção e as linhas de mídia e histórico têm contratos fechados. Os resultados SQL incompatíveis são bloqueados antes da escrita. Para dados válidos, preservam-se consulta, lock, regras de acesso, digest, rodada, respostas e a sequência de atualização, histórico e auditoria dentro do callback MFA. Os quatro testes unitários integram o check e a prova PostgreSQL existente preserva concorrência e rollback. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial: 11 de 48 módulos candidatos convertidos integralmente (22,92%), 37 ainda em JavaScript e 22 entradas no typecheck estrito do CMS.


## TS02B.18 — limites de admissão em TypeScript

TS02B.17 integrada em 700be236a9174f5f21e0ae0d42d9a79e61a34a81, CI pós-merge [50151195322](https://github.com/renanmoraiss/NTC/actions/runs/50151195322) com seis jobs aprovados e sete artefatos. TS02B.18 substitui native-admission.mjs por TypeScript estrito. Tipam-se conexão, parâmetros, resultado e descarte da transação. Janela bigint continua em texto na passagem ao PostgreSQL, com validação da linha e dos contadores recebidos. Preservam-se as consultas, os limites por conta e origem, os registros de auditoria e o tratamento de commit ou rollback incerto. Quatro testes adicionais cobrem escopo, saturação, resultado incompatível e descarte da conexão. A preparação e a prova HTTP e PostgreSQL existentes importam o módulo tipado. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial: 12 de 48 módulos candidatos convertidos integralmente (25%), 36 ainda em JavaScript e 23 entradas no typecheck estrito do CMS.


## TS02B.19 — ingestão de mídia privada em TypeScript

TS02B.18 integrada em 39f6678d4ab84062d9ad577ec58b29a568c3afa7, CI pós-merge [50154724728](https://github.com/renanmoraiss/NTC/actions/runs/50154724728) com seis jobs aprovados e sete artefatos. TS02B.19 substitui native-private-media.mjs por TypeScript estrito. Tipam-se normalização, projeção, parâmetros e retornos SQL. A cota usa bigint para comparar bytes sem arredondamento. Preservam-se o Sharp do lockfile, o digest, a idempotência por proprietário, os limites e a ordem de metadados, binário e auditoria na transação MFA. Resultados SQL incompatíveis são bloqueados antes da gravação seguinte. Quatro testes cobrem repetição, cota, sequência de escrita e falhas de confirmação. A prova PostgreSQL existente continua cobrindo concorrência, integridade e rollback. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial: 13 de 48 módulos candidatos convertidos integralmente (27,08%), 35 ainda em JavaScript e 24 entradas no typecheck estrito do CMS.


## TS02B.20 — configuração de ambiente da foundation e do Next em TypeScript

TS02B.19 integrada em 7a406682649cdbbcc7b68597cdc15c8b1a624b7c, CI pós-merge [50158334913](https://github.com/renanmoraiss/NTC/actions/runs/50158334913) com seis jobs aprovados e sete artefatos. TS02B.20 migra as configurações de ambiente da foundation e do Next nativo para TypeScript estrito. Tipam-se o mapa de variáveis de ambiente, a conexão PostgreSQL, a configuração Next e o contexto MFA. Preservam-se as restrições de runner, flags, origem, escopo, banco descartável e separação das chaves. A preparação da fixture preserva o import relativo da foundation. As duas suítes de ambiente integram o check, com três casos adicionais para o contexto MFA. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial, 15 de 48 módulos candidatos foram convertidos integralmente (31,25%), 33 continuam em JavaScript e 26 entradas integram o typecheck estrito do CMS.


## TS02B.21 — apresentação das coleções em TypeScript

TS02B.20 integrada em 29767e77ab6f8352f641fa4ec4fb78fb8617b33c, CI pós-merge [50162401738](https://github.com/renanmoraiss/NTC/actions/runs/50162401738) com seis jobs aprovados e sete artefatos. TS02B.21 tipa os grupos, colunas e itens de navegação das coleções. Preserva os metadados administrativos existentes, a cópia das listas e a exposição de `users` apenas com indicação explícita do chamador. A prova de compilação verifica a compatibilidade do resultado com os tipos oficiais do Payload, inclusive para `users`. A preparação inclui a fonte tipada na foundation e no Next nativo. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial, 16 de 48 módulos candidatos foram convertidos integralmente (33,33%), 32 continuam em JavaScript e 27 entradas integram o typecheck estrito do CMS.


## TS02B.22 — modelo de conteúdo em TypeScript

TS02B.21 integrada em abc8961a817716afd5f5c65eb27b2cba552c21ff, CI pós-merge [50166340850](https://github.com/renanmoraiss/NTC/actions/runs/50166340850) com seis jobs aprovados e sete artefatos. TS02B.22 migra o modelo de conteúdo para TypeScript estrito com os tipos oficiais do Payload instalados pelo lockfile. O modelo preserva os campos, slugs, relações, limites, versões e regras de acesso, com `users` na primeira posição da composição. As fixtures da foundation, do Next e da preparação local de importação usam a mesma fonte tipada. As provas históricas usam os commits revisados em seus scripts. O gate de contratos do Payload verifica a composição e os campos em Linux e Windows. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial, 17 de 48 módulos candidatos foram convertidos integralmente (35,42%) e 31 continuam em JavaScript. O typecheck geral do CMS tem 27 entradas. O modelo de conteúdo é verificado pelo typecheck estrito da foundation com os tipos oficiais do Payload.


## TS02B.23 — composição administrativa em TypeScript

TS02B.22 integrada em 70f60758d88faf6fdfadeb603ab15308e6714daf, CI pós-merge [50169972923](https://github.com/renanmoraiss/NTC/actions/runs/50169972923) com seis jobs aprovados e sete artefatos. TS02B.23 migra a composição administrativa do modelo de conteúdo para TypeScript estrito. O tipo oficial do Payload verifica a configuração de idioma, os metadados do painel, as coleções e a configuração de GraphQL. A composição preserva o português como idioma padrão, a geração automática do mapa de imports desabilitada e as regras de acesso do modelo. A foundation e o Next nativo usam o módulo tipado na configuração e nas provas existentes. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial, 18 de 48 módulos candidatos foram convertidos integralmente (37,5%) e 30 continuam em JavaScript. A composição administrativa e o modelo de conteúdo integram o typecheck estrito da foundation com os tipos oficiais do Payload.


## TS02B.24 — validação TOTP e envelope do fator em TypeScript

TS02B.23 integrada em 4833de5f41d1a110684e8a721bed5719f4dc52a5, CI pós-merge [50211701588](https://github.com/renanmoraiss/NTC/actions/runs/50211701588) com seis jobs aprovados e sete artefatos. TS02B.24 tipa a validação TOTP com a API oficial do `otplib` fixado e o envelope do fator com os tipos de `node:crypto`. A conversão preserva os passos aceitos, a recusa de reutilização ou coincidência de códigos, o formato do envelope, a autenticação do contexto e o descarte dos buffers temporários. A foundation e o Next usam as mesmas fontes tipadas. Os testes existentes cobrem os vetores públicos, o controle de janelas e a interoperabilidade com Web Crypto. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial, 20 de 48 módulos candidatos foram convertidos integralmente (41,67%) e 28 continuam em JavaScript. O envelope integra as 28 entradas do typecheck estrito geral, e a validação TOTP é verificada na fixture com os tipos oficiais do `otplib`.


## TS02B.25 — recuperação e marcador de prova MFA em TypeScript

TS02B.24 integrada em c7eca988376143a924eeecdb954f08dab46fa5e2, CI pós-merge [50236467618](https://github.com/renanmoraiss/NTC/actions/runs/50236467618) com seis jobs aprovados e sete artefatos. TS02B.25 tipa os códigos de recuperação e a configuração do marcador usado na prova de vínculo MFA. A recuperação preserva o formato, o lote de oito códigos, a validação e o digest vinculado ao fator. Uma amostra fixa verifica a compatibilidade com os digests persistidos. O marcador reaproveita o contrato nativo verificado com os tipos oficiais do Payload e conserva as restrições de acesso. As duas suítes integram o check do repositório. R04–R06 e TS04 seguem antes da fase 08.

No mesmo recorte do inventário inicial, 22 de 48 módulos candidatos foram convertidos integralmente (45,83%) e 26 continuam em JavaScript. O typecheck estrito geral do CMS lista 30 entradas.


## TS02B.26 — criação inicial do administrador em TypeScript

TS02B.25 integrada em 4c4a1c3a2666b7ceabb1530afb87dcec57bdf169, CI pós-merge [50239662241](https://github.com/renanmoraiss/NTC/actions/runs/50239662241) com seis jobs aprovados e sete artefatos. TS02B.26 migra a rotina de criação inicial do administrador para TypeScript estrito com os tipos oficiais do Payload e do adaptador PostgreSQL. A rotina valida as credenciais sintéticas, exige a mesma transação ativa para o SQL e confirma o commit em outra conexão. Mantém o uso único e a prova concorrente. O teste sem banco cobre entrada inválida e rollback após um resultado incompatível do adaptador. As fixtures da foundation e do Next usam a mesma fonte tipada. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 23 de 48 módulos candidatos foram convertidos integralmente (47,92%) e 25 continuam em JavaScript. A criação inicial do administrador integra o typecheck estrito da foundation com os tipos oficiais do Payload.


## TS02B.27 — transações de alteração de conta em TypeScript

TS02B.26 integrada em 979c4fcb15f778f9972bf7b6eb52b9cd144ade56, CI pós-merge [50242557161](https://github.com/renanmoraiss/NTC/actions/runs/50242557161) com seis jobs aprovados e sete artefatos. TS02B.27 tipa as alterações de papel e status de contas da fixture com os tipos oficiais do Payload e os tipos da política nativa. A rotina valida as linhas do PostgreSQL e a contagem de sessões revogadas antes do commit. Preserva os locks, a proteção do último administrador, a auditoria no mesmo cliente e o descarte do cliente quando o commit ou rollback é incerto. O teste sem banco cobre contas com verificação nula, revogação de zero sessões e rollback quando a contagem não é confirmada. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 24 de 48 módulos candidatos foram convertidos integralmente (50%) e 24 continuam em JavaScript. As transações de conta integram o typecheck estrito da foundation com os tipos oficiais do Payload.


## TS02B.28 — transações de sessão em TypeScript

TS02B.27 integrada em c1dfcace7d3a88acc7015a6878c2e403185958a8, CI pós-merge [50244830892](https://github.com/renanmoraiss/NTC/actions/runs/50244830892) com seis jobs aprovados e sete artefatos. TS02B.28 migra login, logout, inspeção e bloqueio de sessões para TypeScript estrito com os tipos oficiais do Payload. Valida o retorno da estratégia nativa e a identidade da sessão bloqueada antes do callback MFA. Preserva a fila por instância, os locks, a confirmação pós-commit, a auditoria e o tratamento de rollback. O teste sem banco cobre rollback no login após resultado incompatível do adaptador. A prova PostgreSQL mantém os cenários de serialização, suspensão, expiração e MFA. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 25 de 48 módulos candidatos foram convertidos integralmente (52,08%) e 23 continuam em JavaScript. As transações de sessão integram o typecheck estrito da foundation com os tipos oficiais do Payload.


## TS02B.29 — inscrição e confirmação de fator TOTP em TypeScript

TS02B.28 integrada em c06627e14f64c8bfc64db5ba96d407a00f339975, CI pós-merge [50249839318](https://github.com/renanmoraiss/NTC/actions/runs/50249839318) com seis jobs aprovados e sete artefatos. TS02B.29 migra a inscrição, ativação e confirmação de fatores TOTP para TypeScript estrito, reutilizando os contratos de sessão e do envelope criptográfico. Valida os resultados do adaptador PostgreSQL, incluindo contagem, campos nulos e inteiros bigint seguros, antes de consumir o passo. Preserva o vínculo à sessão, a expiração, as tentativas, o bloqueio e os callbacks de MFA. A prova sem banco verifica a leitura de fatores válidos e a recusa de resultados incompatíveis. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 26 de 48 módulos candidatos foram convertidos integralmente (54,17%) e 22 continuam em JavaScript. A inscrição TOTP integra o typecheck estrito da foundation com as dependências oficiais.


## TS02B.30 — serviço de MFA nativo em TypeScript

TS02B.29 integrada em e3bae42e02d32e4d2093d22de7cf422f9af01417, CI pós-merge [50252156102](https://github.com/renanmoraiss/NTC/actions/runs/50252156102) com seis jobs aprovados e sete artefatos. TS02B.30 migra o serviço de MFA para TypeScript estrito e reutiliza os contratos de sessão, TOTP, recuperação e auditoria. Valida as linhas de sessão e a configuração de expiração do Payload antes da emissão, com tipagem do retorno do trabalho autorizado. Preserva a rotação de SID, o limite da sessão original, a recência do MFA, a recuperação de uso único, a revogação e os locks existentes. As provas de HTTP, Next e persistência continuam no CI. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 27 de 48 módulos candidatos foram convertidos integralmente (56,25%) e 21 continuam em JavaScript. O serviço de MFA integra o typecheck estrito da foundation com as dependências oficiais.


## TS02B.31 — transporte de upload privado em TypeScript

TS02B.30 integrada em 37d6ec25e060fa00a0498ca574e4e512be7d881d, CI pós-merge [50255001312](https://github.com/renanmoraiss/NTC/actions/runs/50255001312) com seis jobs aprovados e sete artefatos. TS02B.31 tipa o transporte do upload privado, incluindo a requisição, os retornos HTTP, a leitura binária e o contexto MFA. O cliente transacional declara o suporte a buffers já usado pela ingestão PostgreSQL. Preserva os limites de tamanho e de concorrência, o prazo de leitura, a admissão e a revalidação de MFA antes da gravação. A prova sem banco verifica que entradas inválidas são recusadas antes de inicializar o Payload. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 28 de 48 módulos candidatos foram convertidos integralmente (58,33%) e 20 continuam em JavaScript. O transporte de upload integra o typecheck estrito da fixture Next com as dependências oficiais.


## TS02B.32 — fronteira HTTP nativa em TypeScript

TS02B.31 integrada em ee7d4bde36a56714a43091632c4665517955c12c, CI pós-merge [50258710146](https://github.com/renanmoraiss/NTC/actions/runs/50258710146) com seis jobs aprovados e sete artefatos. TS02B.32 tipa a configuração do Payload, o despacho das requisições JSON, os callbacks autorizados por MFA e a emissão de cookies. O módulo mantém as regras de admissão, autorização e auditoria, o vínculo do rascunho à sessão e os formatos de resposta. A configuração usa o padrão do Payload para manter o token disponível à Local API. Foundation e Next usam a mesma fonte tipada. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 29 de 48 módulos candidatos foram convertidos integralmente (60,42%) e 19 continuam em JavaScript. A fronteira HTTP integra o typecheck estrito da foundation com os tipos oficiais do Payload.


## TS02B.33 — sessão e configuração do painel nativo em TypeScript

TS02B.32 integrada em 4adf4416e9d446541f900d69bcbc166cc5663363, CI pós-merge [50261738817](https://github.com/renanmoraiss/NTC/actions/runs/50261738817) com seis jobs aprovados e sete artefatos. TS02B.33 tipa a resolução da sessão administrativa e a configuração do painel com os contratos do React e do Payload. O módulo valida o e-mail retornado pelo PostgreSQL sob o lock da sessão e compartilha o identificador da estratégia MFA com a configuração do painel. Preserva a admissão, a revalidação de MFA, o banco em modo somente leitura e a ausência de fallback para JWT de senha. Layout, página e prova de integração usam as mesmas fontes tipadas. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 31 de 48 módulos candidatos foram convertidos integralmente (64,58%) e 17 continuam em JavaScript. Os dois módulos administrativos integram o typecheck estrito da foundation com as dependências oficiais.


## TS02B.34 — navegação administrativa em TSX

TS02B.33 integrada em a775846c5c5b1eda94c42e8e2dbaf4ee3a0da234, CI pós-merge [50264590747](https://github.com/renanmoraiss/NTC/actions/runs/50264590747) com seis jobs aprovados e sete artefatos. TS02B.34 migra o componente de navegação da prévia e do painel nativo para TSX estrito. A resposta HTTP é validada antes de aparecer na interface, com slugs textuais conhecidos, grupos, colunas e rejeição de duplicatas. O componente preserva a consulta manual, as mensagens de status, a limpeza da lista e o cancelamento de requisições obsoletas. A prova no Chromium cobre a recusa de metadados defeituosos e a recuperação da lista válida. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 32 de 48 módulos candidatos foram convertidos integralmente (66,67%) e 16 continuam em JavaScript. O componente compartilhado integra o typecheck estrito da foundation com os tipos do React.


## TS02B.35 — consulta de registros administrativos em TSX

TS02B.34 integrada em fa02f1a8a42ec5fb5e0de6415e4fa7cfae6ea76e, CI pós-merge [50267666954](https://github.com/renanmoraiss/NTC/actions/runs/50267666954) com seis jobs aprovados e sete artefatos. TS02B.35 migra para TSX estrito a consulta de registros no painel e reaproveita os tipos da resposta da API. A interface valida coleção, títulos, estados, IDs em ordem crescente e o cursor da próxima página antes de renderizar. Preserva a consulta manual, a paginação, o cancelamento e a limpeza da lista. A prova integrada no Chromium cobre a recusa de um cursor inconsistente e a recuperação da lista autorizada. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 33 de 48 módulos candidatos foram convertidos integralmente (68,75%) e 15 continuam em JavaScript. O componente integra o typecheck estrito da foundation com os tipos do React.


## TS02B.36 — formulário de upload privado em TSX

TS02B.35 integrada em 9e49c4a47114c779345b56a1b547f708eb67ff12, CI pós-merge [50282768178](https://github.com/renanmoraiss/NTC/actions/runs/50282768178) com seis jobs aprovados e sete artefatos. TS02B.36 migra o formulário de envio de imagens privadas para TSX estrito e usa os tipos da resposta da ingestão. Preserva o envio binário, os limites de entrada, o cancelamento, as mensagens e o reset do formulário. O comprovante exige um digest textual no formato SHA-256. A prova no Chromium verifica a recusa de uma resposta HTTP 201 com digest de tipo inválido. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 34 de 48 módulos candidatos foram convertidos integralmente (70,83%) e 14 continuam em JavaScript. O formulário integra o typecheck estrito da foundation com os tipos do React.


## TS02B.37 — disponibilidade de imagens em TSX

TS02B.36 integrada em a57ffa263e1f630c584d22c933bcceab9044ea7d, CI pós-merge [50298671875](https://github.com/renanmoraiss/NTC/actions/runs/50298671875) com seis jobs aprovados e sete artefatos. TS02B.37 migra o formulário de consulta e alteração de disponibilidade de imagens para TSX estrito. Usa os tipos dos comandos e da resposta da API. Preserva a confirmação explícita, a validação de ID, digest e rodada e a limpeza de estado após recusa. A prova no Chromium verifica a recusa de uma resposta HTTP 200 com rodada inconsistente e a recuperação da consulta. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 35 de 48 módulos candidatos foram convertidos integralmente (72,92%) e 13 continuam em JavaScript. O formulário integra o typecheck estrito da foundation com os tipos do React.


## TS02B.38 — blocos do editor de rascunhos em TSX

TS02B.37 integrada em df3c7a8c7c35137b0d4c319dcda5e3ea345ec0b1, CI pós-merge [50301386612](https://github.com/renanmoraiss/NTC/actions/runs/50301386612) com seis jobs aprovados e sete artefatos. TS02B.38 migra o componente de blocos do editor para TSX estrito. Usa o contrato de rascunho para os quatro tipos de bloco e representa o ID de mídia vazio durante o preenchimento. Preserva os limites, a edição de trechos, a ordenação e o foco pelo teclado. A prova no Chromium verifica a persistência da formatação escolhida após mover o bloco. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 36 de 48 módulos candidatos foram convertidos integralmente (75%) e 12 continuam em JavaScript. O componente de blocos integra o typecheck estrito da foundation com os tipos do React.


## TS02B.39 — marca institucional dos painéis em TSX

TS02B.38 integrada em dced0ae6285538f6d61aff1b9322aef8dbe0274f, CI pós-merge [50304443349](https://github.com/renanmoraiss/NTC/actions/runs/50304443349) com seis jobs aprovados e sete artefatos. TS02B.39 migra para TSX estrito os quatro componentes da marca institucional dos painéis. As duas fixtures usam a mesma fonte e a mesma folha de estilo. O painel administrativo gera seu mapa de imports com os quatro componentes tipados. O painel nativo usa o ícone pelo mapa já mantido no repositório e importa a apresentação do painel pela mesma fonte. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 37 de 48 módulos candidatos foram convertidos integralmente (77,08%) e 11 continuam em JavaScript. O módulo de marca integra o typecheck estrito da foundation com os tipos do React.


## TS02B.40 — rota de prévia administrativa em TSX

TS02B.39 integrada em 9ee1de5b457ceff932a6404578c58e4548d269d6, CI pós-merge [50307767153](https://github.com/renanmoraiss/NTC/actions/runs/50307767153) com seis jobs aprovados e sete artefatos. TS02B.40 migra a página e o layout da prévia administrativa para TSX e usa os tipos do Next e do React. A fixture do App Router recebe um tsconfig próprio que estende o contrato estrito e inclui os tipos de rota gerados pelo Next. A configuração do App Router resolve também as rotas JavaScript ainda em migração. O typecheck obrigatório da foundation mantém `allowJs: false` e verifica os dois arquivos TSX. O tsconfig das migrations permanece separado. A prova no Chromium confere localização, metadados, ausência de registros no HTML inicial e o fluxo de consulta da prévia. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 39 de 48 módulos candidatos foram convertidos integralmente (81,25%) e 9 continuam em JavaScript.


## TS02B.41 — rota do painel administrativo nativo em TSX

TS02B.40 integrada em 8b99c9360c1aaf9bd2a5e0356af7f6e40638e8d3, CI pós-merge [50311418834](https://github.com/renanmoraiss/NTC/actions/runs/50311418834) com seis jobs aprovados e sete artefatos. TS02B.41 migra a página e o layout do painel nativo para TSX, com os tipos do Next, do React e das entradas de apresentação do Payload. Preserva a verificação de sessão, o redirecionamento para a prévia e a recusa das ações genéricas do Payload. A prova no Chromium verifica o redirecionamento de uma consulta com parâmetros mesmo sob sessão MFA. Linux e Windows executam também o typecheck estrito da configuração do App Router. Essa configuração resolve os módulos JavaScript ainda em migração. O typecheck estrito da foundation mantém `allowJs: false`. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 41 de 48 módulos candidatos foram convertidos integralmente (85,42%) e 7 continuam em JavaScript.


## TS02B.42 — transporte HTTP do App Router em TypeScript

TS02B.41 integrada em 20c73df170987a10835c1879d61680287b523958, CI pós-merge [50314566514](https://github.com/renanmoraiss/NTC/actions/runs/50314566514) com seis jobs aprovados e sete artefatos. TS02B.42 migra a rota HTTP e seu manipulador para TypeScript estrito. O manipulador usa os tipos de requisição, resposta, configuração e da operação de rascunhos fornecida à fronteira HTTP. Preserva os métodos, os limites de corpo, as respostas de recusa e o encaminhamento separado do upload binário. A prova integrada confere também as respostas a HEAD, OPTIONS e PUT. Os dois arquivos integram o typecheck obrigatório do App Router em Linux e Windows. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 43 de 48 módulos candidatos foram convertidos integralmente (89,58%) e 5 continuam em JavaScript.


## TS02B.43 — projeção e procedência da importação histórica em TypeScript

TS02B.42 integrada em 9f46796520bf3de2cc8d4f2da9ce2bab6f34ac99, CI pós-merge [50318549103](https://github.com/renanmoraiss/NTC/actions/runs/50318549103) com seis jobs aprovados e sete artefatos. TS02B.43 migra a projeção histórica e a verificação da procedência das dependências importadas para TypeScript estrito. Usa os contratos dos leitores SQL, valida os limites vindos da configuração e conserva o leitor em snapshot somente leitura. A comparação reutiliza os normalizadores e verificadores históricos, preserva a ordem e a nulidade dos dados e mantém `authorized: false` nas classificações. Os dois módulos integram a compilação obrigatória da fixture em Linux e Windows. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 45 de 48 módulos candidatos foram convertidos integralmente (93,75%) e 3 continuam em JavaScript.


## TS02B.44 — composição do painel nativo em TSX

TS02B.43 integrada em ffa48bb144fb620e7459a655ab3dae4e2a494a49, CI pós-merge [50321707065](https://github.com/renanmoraiss/NTC/actions/runs/50321707065) com seis jobs aprovados e sete artefatos. TS02B.44 migra o componente de composição do painel nativo para TSX. Atualiza a referência na configuração e no mapa de imports do Payload e preserva a marca, a ordem das seções e os componentes que o painel apresenta após a autorização. O componente integra o typecheck estrito do App Router em Linux e Windows. R04–R06 e TS04 seguem antes da fase 08.

No recorte do inventário inicial, 46 de 48 módulos candidatos foram convertidos integralmente (95,83%). Os dois restantes são o editor de rascunhos (`DraftEditor.jsx`) e o serviço de rascunhos (`native-drafts.mjs`).

## TS02B.45 — editor de rascunhos em TSX

TS02B.44 integrada em 4b4f32af0a4d7c3545e28fa92d47ce56a68b8a89, CI pós-merge [50367729412](https://github.com/renanmoraiss/NTC/actions/runs/50367729412) com seis jobs aprovados e sete artefatos. TS02B.45 migra o editor do painel nativo para TSX sob o typecheck estrito do App Router. Tipifica os comandos, a edição local, os estados do painel e as respostas HTTP validadas a partir de `unknown`. Reutiliza o contrato de blocos salvos e o tipo dos blocos em edição, incluindo referências de imagem ainda vazias. Preserva formatos HTTP, vínculo de sessão, revalidação, revisão editorial, operações de publicação e apresentação.

No recorte do inventário inicial, 47 de 48 módulos candidatos foram convertidos integralmente (97,92%). Resta o serviço de rascunhos (`native-drafts.mjs`).

## TS02B.46 — serviço de rascunhos em TypeScript

TS02B.45 integrada em add9ef255db0f970bf8e9664738c4d52d7ef11ef, CI pós-merge [50371698117](https://github.com/renanmoraiss/NTC/actions/runs/50371698117) com seis jobs aprovados e sete artefatos. TS02B.46 migra o serviço de rascunhos para `.mts`, com comandos discriminados, validação de entradas e linhas SQL a partir de `unknown` e reaproveitamento dos contratos editoriais existentes. O typecheck estrito verifica a fonte Node e a rota Next do CMS. Permanecem os contratos HTTP, SQL, transações, auditoria e cálculo de proveniência.

O conjunto inicial `integrated-app-convert` alcança 48 de 48 módulos convertidos (100%). A homologação TS04 ainda exige inventário residual atualizado, revisão das provas ativas e das exceções por caminho e a evidência do commit exato.

## TS04.A — inventário residual

TS02B.46 integrada em `aeed4a5d428768fd4e84726721e3dd847b9af29c`. O [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50376343144/attempts/2) aprovou os seis jobs e disponibilizou sete artefatos após a reexecução do gate, cuja primeira tentativa falhou no checkout do runner. O [inventário residual da TS04](typescript-residual-review.md) registra 210 arquivos JavaScript, 140 com uso identificado no CI, com classificação por caminho e cobertura do typecheck. O mapa manual do painel nativo é o primeiro candidato de conversão identificado por esta revisão.

## TS04.B.1 — mapa de imports do painel nativo em TypeScript

TS04.A integrada em `6b2f59ec10bb6f8da685de928b105fc64490ba77`, com seis jobs e sete artefatos aprovados no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50387166322). O mapa manual do painel nativo passa a `importMap.ts` e usa o tipo oficial `ImportMap` do Payload, com inferência dos três componentes registrados. O layout e a página passam a importar a fonte TypeScript. As chaves de resolução do Payload, o vínculo com os componentes e a configuração de geração manual são preservados.

Na comparação com o manifesto TS04.A, esta entrega retira um caminho JavaScript e acrescenta um TypeScript. O recorte passa a 209 arquivos JavaScript, dos quais 139 têm uso identificado no CI pelos mesmos fluxos do levantamento. A revisão das provas, das configurações e das exceções segue na TS04.

## TS04.B.2 — configuração da fixture Next nativa em TypeScript

TS04.B.1 integrada em `eeee51d229926b3a485a2677e1c6a210be90a566`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50390662084). A fixture usa `next.config.mts`, reconhecido pelo Next fixado quando o Node 24 oferece carregamento nativo de TypeScript. A configuração ESM conserva a raiz Turbopack relativa ao arquivo, `withPayload`, o guard do ambiente e os cabeçalhos do painel. O preparador, a verificação de inicialização da persistência e o typecheck estrito apontam para o novo arquivo.

Os dois caminhos JavaScript identificados no carregamento do painel nativo pela TS04.A foram convertidos. O recorte passa a 208 arquivos JavaScript, dos quais 138 têm uso identificado nos fluxos de CI inventariados. A revisão das provas, das demais configurações e das exceções segue na TS04.

## TS04.B.3 — verificação da evidência de adoção em TypeScript

TS04.B.2 integrada em `81e8ff88d87327e8152ab8184025a0438a815ae7`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50415743791). O verificador de evidência de adoção passa a `adoption-import-evidence.mts`, com valores de evidência tratados como `unknown` e resultado discriminado. O typecheck estrito do Next verifica a fonte usada pela prova integrada. São preservados os motivos de recusa para evidências válidas ou malformadas, a comparação das projeções e dos fingerprints e o caráter diagnóstico do resultado.

O recorte passa a 207 arquivos JavaScript, dos quais 137 têm uso identificado no CI. Restam cinco dependências JavaScript de migração alcançadas pelo programa TypeScript da fixture Next.

## TS04.B.4 — projeção de documentos persistidos em TypeScript

TS04.B.3 integrada em `fba5f3b921d1f079a5a0776617d42a24a96c5e6d`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50418018808). A projeção compartilhada passa a `persisted-projection.mts` e entra nas verificações estritas de Node e Next. O módulo recebe documentos como `unknown` e tipifica a projeção após a validação. A conversão preserva a ordem, a nulidade, a validação dos campos e o formato consumido pelas provas de importação e adoção. As provas locais históricas continuam usando o JavaScript dos checkouts históricos verificados pelos respectivos executores.

O recorte passa a 206 arquivos JavaScript, dos quais 136 têm uso identificado no CI. Foram convertidas duas das seis dependências JavaScript de migração alcançadas pelo programa TypeScript da fixture Next.

## TS04.B.5 — revisão do plano de importação em TypeScript

TS04.B.4 integrada em `8d5e89f5e929e044a627bfb2c2815531af1fcbb4`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50420521585). A revisão do plano passa a `import-review.mts` e entra no typecheck estrito de Node e Next. O módulo tipifica os registros, as relações, os diagnósticos e os estados da classificação hipotética. Preserva a ordem das dependências, a propagação de bloqueios e o relatório da ferramenta local. Os executores históricos conservam as fontes referenciadas pelas provas originais.

O recorte passa a 205 arquivos JavaScript, dos quais 135 têm uso identificado no CI. Foram convertidas três das seis dependências JavaScript de migração alcançadas pelo programa TypeScript da fixture Next.

## TS04.B.6 — plano de identidades de migração em TypeScript

TS04.B.5 integrada em `8c73e9417ccb93c4b4b726a6345827017b61da50`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50422494423). O plano passa a `identity-plan.mts` e entra no typecheck estrito de Node e Next. Reutiliza os contratos da revisão de importação e tipifica as fontes editoriais, os vínculos de mídia e o grafo de identidades lógicas. Preserva a ordem das relações, os bloqueios, os diagnósticos e os relatórios das ferramentas locais. As provas históricas conservam as fontes das revisões de referência.

O recorte passa a 204 arquivos JavaScript, dos quais 134 têm uso identificado no CI. Foram convertidas quatro das seis dependências JavaScript de migração alcançadas pelo programa TypeScript da fixture Next.

## TS04.B.7 — contrato de importação do Payload em TypeScript

TS04.B.6 integrada em `4dd295916407cdee248f01593f07fbf21bcf4937`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50424667808). O contrato passa a `payload-contract.mts` e entra no typecheck estrito de Node e Next. Tipifica as definições de campos, as projeções editoriais, os vínculos e os diagnósticos dos candidatos. Preserva as validações, a ordem dos dados, os fingerprints e os bloqueios de escrita. Os consumidores ativos usam o módulo tipado e as provas históricas conservam as fontes das revisões de referência.

O recorte passa a 203 arquivos JavaScript, dos quais 133 têm uso identificado no CI. Foram convertidas cinco das seis dependências JavaScript de migração alcançadas pelo programa TypeScript da fixture Next. Resta `institutional-import.mjs` nesse recorte.

## TS04.B.8 — lote institucional e classificação de rascunhos em TypeScript

TS04.B.7 integrada em `ecb0438e1b58f929a06897da85478cc363705a47`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50426909664). O módulo `institutional-import.mts` tipifica propostas, vínculos, operações bloqueadas e os estados da comparação com evidências de rascunhos persistidos. Preserva a ordem das dependências, o formato do lote e os resultados da classificação. Os consumidores ativos usam a nova extensão e as provas históricas conservam as fontes das revisões de referência.

As seis dependências de migração identificadas no programa TypeScript da fixture Next foram convertidas. A fixture volta a herdar `allowJs: false` do contrato Payload e o programa passa a verificar apenas fontes próprias em TypeScript. O inventário passa a 202 arquivos JavaScript, dos quais 132 têm uso identificado no CI. A homologação TS04 ainda inclui o build Next/Payload do CMS e a revisão dos demais caminhos ativos e exceções.

## TS04.C.1 — build da fixture integrada Next/Payload

TS04.B.8 integrada em `bd586a90620db2d6705dbd447c081160c40cf2ce`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50429672158). O job CMS Foundation executa `next build` da fixture integrada com as dependências fixadas, após configurar o PostgreSQL descartável e o contexto da fixture. Exige o `BUILD_ID` e registra o resultado no artefato de persistência antes de iniciar a prova existente de navegação em `next dev`. A revisão residual dos caminhos ativos e das exceções continua pendente na TS04.

## TS04.C.2 — revisão dos caminhos JavaScript remanescentes

TS04.C.1 integrada em `ce81eebf7bc2dd32af429bfa42289831282d7a83`, com seis jobs, sete artefatos e build Next/Payload aprovado no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50447419926). A [revisão residual atualizada](typescript-residual-review.md#ts04c2--revisão-após-o-build-da-fixture-integrada) confirmou 202 fontes JavaScript, com 132 alcançadas pelos fluxos de CI examinados. Registra os pontos de entrada restantes da foundation e do painel anterior, os usos exclusivos de provas e as propostas de exceção por caminho. A conversão da configuração da foundation é o próximo lote identificado.

## TS04.C.3 — configuração original da foundation em TypeScript

TS04.C.2 integrada em `c75b85a664130fb4a6a5697509b4d4be064c703a`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50449335502). A configuração passa a `payload.config.ts` e entra no typecheck estrito com os tipos oficiais do Payload em Linux e Windows. O CLI encontra a configuração pelo nome padrão. O preparador e os executores de persistência e smoke usam o novo caminho. A coleção sintética, as regras de acesso e a migration original são preservadas.

O recorte passa a 201 fontes JavaScript, com 131 alcançadas pelos fluxos de CI examinados. Restam os dez caminhos do painel anterior para conversão ou substituição com cobertura equivalente, além da revisão das provas e das exceções.

## TS04.C.4 — ambiente e inicialização do painel anterior em TypeScript

TS04.C.3 integrada em `872d0221254d13449f94dade5d1f2da866cb9ab6`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50451354591). Os módulos `environment.mts`, `payload-cli.mts` e `start-admin.mts` entram no typecheck estrito de Node. O preparador, os comandos locais e o job HTTP usam os mesmos pontos de entrada TypeScript. São preservados a validação de ambiente e origem, os comandos permitidos do Payload e a inicialização em loopback.

O recorte passa a 198 fontes JavaScript, com 128 alcançadas pelos fluxos de CI examinados. Restam sete caminhos de aplicação e configuração do painel anterior, além do mapa inicial em avaliação como exceção técnica.

## TS04.C.5 — configuração e proxy do painel anterior em TypeScript

TS04.C.4 integrada em `22a47adf4b984f7ac358b4e3031338d5d5a0812b`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50452981212). A fixture anterior passa a usar `next.config.mts`, `payload.config.ts` e `proxy.ts`. Inclui um contrato estrito verificado no Linux e no Windows com as dependências fixadas. O CLI, o alias do App Router e a preparação da conta sintética apontam para a configuração TypeScript. A prova HTTP preserva os cenários de origem, cabeçalhos, migration e autenticação.

O recorte passa a 195 fontes JavaScript, com 125 alcançadas pelos fluxos de CI examinados. Restam os quatro arquivos de rotas e layout do painel anterior, além do mapa inicial em avaliação como exceção técnica.

## TS04.C.6 — rotas e layout do painel anterior em TypeScript

TS04.C.5 integrada em `9dcb4884f574cba97ac2b75d2f0ad4d9772d2ff1`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50454670360). As páginas administrativas, o layout e a rota REST passam a TypeScript e entram no typecheck estrito da fixture. A apresentação usa os tipos oficiais do Payload e adapta os segmentos opcionais da rota. O gerador continua a escrever `importMap.js`, consumido por meio do contrato `importMap.d.ts`. O `tsconfig.json` da fixture concentra o alias do Payload e a checagem das rotas.

Os dez pontos de aplicação e configuração do painel anterior identificados na revisão residual estão convertidos. O recorte passa a 191 fontes JavaScript, com 121 alcançadas pelos fluxos de CI examinados. A TS04 ainda inclui a revisão das provas e das exceções técnicas.

## TS04.D.1 — executores de persistência da foundation em TypeScript

TS04.C.6 integrada em `d267f098f667b79143399a08c3909885381deaca`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50489217897). Os executores `smoke.mts` e `ci-persistence.mts` entram no typecheck estrito do Payload em Linux e Windows. Os comandos da fixture preservam as duas repetições de CRUD, as recusas de acesso, as verificações em três processos e a limpeza dos dados sintéticos.

O recorte passa a 189 fontes JavaScript, com 119 alcançadas pelos fluxos de CI examinados. A conversão das demais provas e a avaliação das exceções continuam abertas.

## TS04.D.2 — provas de modelagem editorial e composição administrativa em TypeScript

TS04.D.1 integrada em `ad3f1fd0226da4512e0b83a317b6beb85441d323`, com seis jobs e sete artefatos no [CI pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/50490974123). Os executores `content-model-ci.mts` e `admin-content-ci.mts` entram no typecheck estrito com os tipos oficiais do Payload e do PostgreSQL. A prova mantém a gravação das relações e versões em banco descartável, as recusas de acesso e a releitura da mesma fixture com transações somente leitura. A composição usa a requisição local do Payload para verificar cada função de acesso.

O recorte passa a 187 fontes JavaScript, com 117 alcançadas pelos fluxos de CI examinados. A TS04 continua com a revisão das demais provas e exceções.
