# Engenharia — política consolidada de homologação (EA.7)

Estado: consolidação em homologação. A infraestrutura EA.1–EA.6C está integrada. Referência inicial: main 5a925cce0b1ee3a6748edce94bc5ef63024d6bf8, execução [48355070371](https://github.com/renanmoraiss/NTC-Website/actions/runs/48355070371), seis jobs aprovados e sete artefatos publicados. Esta referência histórica não substitui a validação de um commit posterior.

## Decisão e responsabilidades

O GitHub Actions é a fonte primária de homologação automatizada. O agente pode implementar, consultar checks, investigar falhas e preparar PRs; o mantenedor mantém a responsabilidade pelas decisões de arquitetura e pode delegar merges. Em 10/12/2026, autorizou o agente a executar os merges dos PRs deste desenvolvimento do CMS, sob os mesmos critérios de revisão e homologação. Dependabot, outros projetos e alterações de origem não confirmada não estão autorizados. A repetição local de uma suíte não é obrigatória quando o CI oferece evidência equivalente, completa e atual. Não exigir instalação local de Docker para usar essa infraestrutura. Testes locais permanecem complementares para cenários não cobertos, em especial diferenças de ambiente e validação visual.

A política é vinculante para a revisão do projeto, mas não constitui enforcement administrativo. Em 2026-12-09, a API do GitHub retornou protected=false para main. Nenhuma regra de proteção, ruleset, permissão ou configuração de merge será alterada sem autorização separada do mantenedor. Recomenda-se avaliar, conforme disponibilidade do plano, proteção de main com checks obrigatórios, base atualizada e vedação de force push e exclusão; não exigir aprovação impossível de obter em um projeto com mantenedor único. Não habilitar auto-merge. Esta entrega não altera o site público nem autoriza deploy.

## Matriz de cobertura

| Job obrigatório                             | Cobertura homologada na referência                                                                                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| quality                                     | Linux: check, build, auditoria completa e 95 testes Playwright                                                                                                         |
| Navigation and browser regression (Windows) | Check, build, auditoria e 95 testes Playwright; cinco repetições de Parceiros e cinco de Quem Somos                                                                    |
| CMS foundation (Linux)                      | Instalação estrita, auditoria, 13 testes de ambiente, 26 testes do framework sem banco; migration original, dois smokes e três processos independentes de persistência |
| PostgreSQL infrastructure (Linux)           | Três migrations de identidade, 22 grupos SQL, nove rejeições esperadas, 12 cenários concorrentes e 12 bloqueios observados; integridade e cleanup                      |
| CMS admin HTTP (Linux)                      | Instalação estrita, auditoria, 30 testes de configuração, migration, 13 testes HTTP e fluxo nativo de login, cookie, logout e rejeição do cookie anterior              |
| Mandatory quality gate                      | Cinco resultados success e sete IDs distintos de artefatos                                                                                                             |

As contagens acima descrevem a referência de homologação, não limites máximos para novas entregas. Testes repetidos em Linux e Windows, grupos SQL e cenários de integração não devem ser somados como se fossem casos unitários únicos. Registrar contagens por suíte, plataforma e cenário. Preservar a cobertura ao evoluir o código.

## Evidências obrigatórias

- browser-evidence: navegador Linux.
- browser-evidence-windows: suíte principal Windows.
- browser-evidence-windows-partners: cinco repetições de Parceiros.
- browser-evidence-windows-about: cinco repetições de Quem Somos.
- postgres-evidence: JSON e Markdown verificados antes do upload.
- cms-persistence-evidence: marcos de persistência e descarte.
- cms-admin-http-evidence: marcos de execução administrativa e descarte.

Retenção de 14 dias. O gate confere resultados dos jobs e IDs retornados pelo upload; não reabre todos os ZIPs e não é atestação criptográfica. Conferir logs e, quando necessário, baixar os artefatos para investigação. Registrar metadados e resultados não sensíveis da revisão antes de expirarem os artefatos; não versionar traces brutos, credenciais, fixtures de autenticação ou dumps.

## Procedimento de revisão e merge

1. Ler AGENTS.md, README.md e a arquitetura relevante. Conferir main, head do PR, diff e escopo. Manter alterações pequenas, revisáveis e sem dependências ou privilégios não aprovados.
2. Executar os checks previstos no workflow do evento pull_request. Conferir o head, a base atual, o SHA realmente testado (pode ser merge sintético), ID e tentativa da execução.
3. Exigir os seis jobs concluídos com success e as sete evidências obrigatórias. Conferir etapas e suítes previstas; não aceitar falha, cancelamento, skip obrigatório, neutral, resultado obsoleto ou ausência de execução. Conferir logs de auditoria sem vulnerabilidades conhecidas e descarte dos ambientes experimentais.
4. Registrar resultados por suíte, limitações e evidências complementares de cenários novos. Se houver lacuna, adicionar testes antes da aprovação ou manter a entrega bloqueada. Se head ou base mudar, revalidar a combinação atual.
5. O mantenedor ou o agente expressamente autorizado revisa e realiza o merge de PR do CMS somente após os critérios anteriores, sem conflito, revisão bloqueante ou mudança de head/base. Usar squash conforme padrão do projeto, com SHA esperado do head, sem contornar proteção, e revalidar o estado imediatamente antes. Validar a execução push correspondente ao commit efetivo de main, com os mesmos critérios. Uma execução verde anterior não homologa outro commit. Não iniciar entrega dependente antes de homologação pós-merge.

## Tratamento de falhas

Preservar a execução original e identificar job, etapa, teste, SHA e causa observada. Distinguir falha funcional, teste incorreto, vulnerabilidade, infraestrutura e intermitência; não presumir causa raiz. Inspecionar traces quando disponíveis, sem divulgar segredos. Corrigir na mesma branch quando o escopo permitir; caso contrário, separar o trabalho. Documentar a justificativa de reexecução. Uma execução verde não apaga a falha anterior.

Não aumentar timeouts, remover testes, habilitar retries ou tolerar vulnerabilidades para obter aprovação. Playwright mantém retries zero e as repetições deliberadas são verificações adicionais, não tentativas para esconder uma falha. Não usar continue-on-error nos checks obrigatórios. Bloqueios por faturamento ou indisponibilidade de runner permanecem bloqueios. Em falha pós-merge, interromper novas entregas dependentes, investigar e preparar correção ou proposta de reversão para revisão humana; não reescrever main.

## Política de formatação (revisão de 15/12/2026)

O Prettier deixa de integrar `npm run check` e passa a ser verificação informativa isolada no job Linux, após os testes de navegador, com timeout de um minuto e `continue-on-error` apenas nessa etapa. O comando `npm run format:check` mantém o código de saída original e os diagnósticos; `npm run format` permanece disponível. Divergência de estilo ou indisponibilidade do formatador não impede revisão, testes ou merge. Esta decisão substitui exclusivamente as exigências anteriores de preflight e aprovação de formatação registradas nos incidentes históricos abaixo. Permanecem obrigatórios os seis jobs, sete artefatos e todos os controles funcionais, de segurança e integridade, sem tolerância a falhas desses controles.

## Segurança e isolamento

Actions fixadas por SHA, checkout sem persistir credenciais, token com contents: read. Instalações experimentais estritas e lockfiles revisados; auditoria de produção e desenvolvimento sem exceções de severidade. Não confundir auditoria npm com auditoria de imagens, segurança completa ou ausência de vulnerabilidades desconhecidas.

O CI experimental usa bancos descartáveis distintos para identidade, autoridade, foundation e painel. O [ADR 001](adr-001-payload-first.md) estabelece um banco de aplicação como destino; não altera os ambientes ou contratos atuais nesta entrega. PostgreSQL 18.7 fixado por digest, sem bind mounts, sem modo privilegiado. Identidade usa network none; os dois experimentos Payload exigem TCP restrito ao loopback do runner. Guards de ambiente evitam uso acidental, mas não autenticam o runner nem isolam processos privilegiados. Credenciais sintéticas efêmeras, sem arquivos .env em Git. Nunca acessar o PostgreSQL local do mantenedor pelo CI, nem usar contas ou dados institucionais. Cleanup tratado como requisito de sucesso; cancelamento abrupto pode impedir descarte e evidência.

## Cobertura complementar e próximos passos

A equivalência automatizada abrange os cenários da matriz, não todas as funcionalidades futuras. Ainda exigem evidência própria: identidade e MFA definitivos, TOTP com consumo atômico e prevenção de replay, recuperação de uso único, sessões e revogação, auditoria, logins das futuras roles de runtime, rate limiting e ataques concorrentes, migrações de dados existentes, carga, backup e restauração, validação visual e acessibilidade do painel, fluxos editoriais e armazenamento de mídia. O painel HTTP experimental não demonstra segurança de produção, bootstrap nativo, recuperação de senha ou RBAC definitivo.

A aprovação institucional de conteúdo, direitos de mídia, publicação, DNS, HTTPS e plano de reversão continua humana. A partir da aprovação do [ADR 001](adr-001-payload-first.md), seguir o [plano de transição Payload-first](cms-payload-first-transition.md) e o roadmap ativo. As etapas de identidade e autoridade anteriores são históricas; substituir cobertura somente com revisão explícita e evidência das propriedades do novo runtime. Cada nova operação sensível deve ter testes positivos, negativos e concorrentes quando aplicáveis; preservar o contrato fechado por padrão. Nenhuma etapa desta política autoriza produção.

## Histórico das entregas

- EA.1: PR #74, CI 48274403995 — arquitetura e critérios de homologação.
- EA.2: PR #75, CI 48277755877 — [PostgreSQL descartável](engineering-postgres-ci.md).
- EA.3: PR #76, CI 48280854879 — [migrations e SQL](engineering-postgres-migrations.md).
- EA.4: PR #77, CI 48317072393 — [concorrência real](engineering-postgres-concurrency.md).
- EA.5: PR #78, CI 48321618316 — [evidências](engineering-postgres-evidence.md).
- EA.6A: PR #79, CI 48327521646 — [gate](engineering-quality-gate.md).
- EA.6B: PR #80, CI 48331533031 — [persistência Payload](engineering-payload-persistence.md).
- EA.6C: PR #81, CI 48355070371 — [painel HTTP](engineering-cms-admin-http.md).
- EA.7: consolidação em homologação neste PR.

### Incidente pós-merge do PR #101

A execução push [48910645078](https://github.com/renanmoraiss/NTC-Website/actions/runs/48910645078), commit 0f83b6ff81fe241b88ed01532d9d1bfcbcb4ef82, falhou em Windows E2E: 95/96 testes passaram; o cenário agregado de acessibilidade excedeu o timeout de 30 s. O gate recusou a homologação e os dois grupos de repetição Windows não foram executados. Linux E2E, foundation, PostgreSQL e CMS admin HTTP passaram. O CI pré-merge 48910076098 aprovou os 96 testes Windows (o cenário agregado levou 4,2 s). O mesmo cenário passou em 4,5 s no Linux pós-merge.

O trace do artefato browser-evidence-windows 16588024027 mostrou navegação mobile para /contato/ de aproximadamente 19,9 s, sem erro HTTP de resposta principal. Não há violação axe registrada no log; a causa da lentidão do runner/navegador não foi determinada. O PR #101 não modificou frontend, testes de navegador ou configuração Playwright. Não classificar o timeout como regressão funcional confirmada nem como falso positivo confirmado.

Correção: decompor o cenário agregado em seis testes independentes (Home e Contato em 1440 e 390 px; Contato com submenu aberto em ambos os tamanhos), mantendo as mesmas três tags WCAG e exigindo estado aberto antes da auditoria. Preservar bloqueio de origem, timeout padrão por teste, retries zero, workers, workflows, demais testes e política de artefatos. O total esperado passa de 96 para 101 testes E2E por plataforma, sem eliminar verificações anteriores. A alteração isola cenários e melhora a localização da falha, não comprova solução da lentidão subjacente. Exigir homologação completa pré e pós-merge da correção antes de iniciar a etapa 03B.2C.

### Incidente pré-merge do PR #104

A execução [48916823391](https://github.com/renanmoraiss/NTC-Website/actions/runs/48916823391), head 8990af62, falhou na inicialização do Next por detectar o tsconfig.json das migrations da foundation, sem TypeScript instalado na PoC. O head ee6cacc8 separou a raiz JavaScript em native-next, preservou o tsconfig e o lockfile, e adicionou prontidão HTTP. A execução [48927672006](https://github.com/renanmoraiss/NTC-Website/actions/runs/48927672006) comprovou a correção e aprovou toda a foundation, mas falhou no Windows: tentativa 1, 100/101 E2E (Últimas Notícias); tentativa 2, 101/101 E2E, 5/5 Parceiros e 4/5 Quem Somos. Gate reprovado nas duas tentativas. Nenhum merge.

Os traces dos artefatos 16596487782 e 16597285991 mostram documentos retornando HTTP 200 (requisições diretas de aproximadamente 41 e 106 ms), mas grupos de scripts e imagens locais permanecendo pendentes por aproximadamente 26–31 s. O clique de Quem Somos consumiu cerca de 27 s na camada cliente; não houve falha funcional de conteúdo comprovada. O mesmo teste de Notícias havia passado em 2,2 s em Windows no head anterior. Não atribuir toda a latência ao servidor ou ao runner sem prova causal.

O guard anterior interceptava todos os recursos com page.route('**/*') e chamava route.continue individualmente. A correção usa RegExp ancorada, com origem escapada e delimitador de autoridade, para despachar somente URLs de outras origens ao callback de bloqueio. A versão fixada do Playwright [v1.65.1](https://github.com/microsoft/playwright/blob/v1.65.1/packages/playwright-core/src/server/dispatchers/pageDispatcher.ts) libera URLs não correspondentes no dispatcher sem a chamada adicional do cliente. Um predicado de função não teria a mesma otimização, pois [prepareInterceptionPatterns](https://github.com/microsoft/playwright/blob/v1.65.1/packages/playwright-core/src/client/network.ts) usa glob universal nesse caso. O Chromium ainda intercepta no protocolo e desabilita cache enquanto houver routing, conforme [crNetworkManager](https://github.com/microsoft/playwright/blob/v1.65.1/packages/playwright-core/src/server/chromium/crNetworkManager.ts); portanto a correção reduz sobrecarga, não comprova eliminação da causa subjacente nem restaura cache. Não é firewall de egress.

O novo teste verifica origens próximas, esquema e porta diferentes, acesso local com hidratação e bloqueio de outra origem sintética em porta efêmera de loopback, com erro de bloqueio explícito e zero conexões ao listener. Não faz requisições a serviços reais externos. Mantém todas as asserções de navegação, os seis casos de acessibilidade, 30 s de timeout padrão, retries zero, workers, duas séries de cinco repetições, workflows e artefatos. Total esperado: 102 E2E por plataforma. A alteração é uma hipótese de mitigação fundamentada nos traces e no código do framework; exigir CI completo no novo head e depois na main. Não considerar reexecução ou alteração de código evidência de sucesso por si só.

### Incidente pré-merge do PR #105

A execução [48931395032](https://github.com/renanmoraiss/NTC-Website/actions/runs/48931395032), head 6a8cceeb, reprovou quality Linux e Windows na etapa format:check de npm run check, exclusivamente com aviso Prettier em native-account-ci.mjs. O gate reprovou por ausência de aprovação dos dois jobs e dos quatro artefatos de navegador. Não houve execução E2E nessa tentativa. CMS foundation, PostgreSQL infrastructure e CMS admin HTTP foram aprovados. Os logs da foundation confirmam os marcos 03B.2A, 03B.2B, 03B.2C.1, 03B.3A (rollback após escrita, revogação nativa, 50 chamadas em dois pools com um vencedor e 49 recusas, último administrador preservado) e 03B.2C.2, com descarte final.

Correção mínima: extrair a variável de token de verificação em native-account-ci.mjs, seguindo o padrão existente em native-auth-ci.mjs, sem alterar as asserções, transações ou cobertura. Revisão estática não equivale a Prettier executado. O ambiente local não conseguiu resolver registry.npmjs.org para obter a versão 3.10.1 fixada; a confirmação do formatador e a execução completa permanecem obrigatórias no novo head.

Preflight de futuras entregas: executar o formatador fixado nos arquivos alterados e npm run format:check na raiz com as dependências do lockfile, antes de considerar a revisão local completa; registrar explicitamente quando o ambiente impedir essa execução. Não substituir a versão fixada por outra, não flexibilizar printWidth ou excluir arquivos da verificação. Preservar seis jobs, sete artefatos, retries zero e todas as verificações. A main permanece no commit homologado do PR #104 até a aprovação integral.

A segunda execução [48931906253](https://github.com/renanmoraiss/NTC-Website/actions/runs/48931906253), head 17ef0391, repetiu o aviso Prettier no mesmo arquivo nas duas plataformas. Não houve E2E nas duas execuções. A auditoria cruzada dos logs confirmou 13/13 testes de ambiente e 58/58 testes de framework nas duas execuções, além da prova 03B.3A (um vencedor, 49 recusas, rollback e revogação), integração Next e descarte. Os demais jobs de infraestrutura e painel também passaram. Não há evidência de falha funcional nos cenários executados; as etapas posteriores de quality permanecem sem evidência atual.

Correção complementar: simplificar as chamadas aninhadas no teste de contas, mantendo valores, SQL, número de chamadas e asserções. A versão fixada do Prettier não está disponível no ambiente do agente e as tentativas de obtenção por npm/CDN não foram bem-sucedidas; não afirmar aprovação de formatação local. O comando npm run format:check passa a executar scripts/check-format.mjs, que invoca o mesmo CLI local fixado com --check . e preserva integralmente o código de saída. Se houver divergência, consulta --list-different ., calcula a formatação em memória e compara em arquivos temporários usando git diff sem diff externo, sem textconv, sem alterar o checkout. O diagnóstico adicional emite apenas nomes de arquivos e intervalos numéricos de linhas, não o conteúdo do diff. Não modifica configuração, arquivos ignorados, dependências, lockfile, workflow ou condição de aprovação. Uma falha do diagnóstico não transforma reprovação em sucesso.

Os três testes do helper foram executados localmente e serão incluídos na suíte test:workflow-security. Uma prova local complementar com CLI/API sintéticos confirmou status 0, 1 e 2 preservados, relatório de intervalo na falha, conteúdo não impresso e fixture inalterada. Essa prova não substitui a execução do Prettier real fixado nem o CI completo. Antes de novos PRs, executar npm ci e npm run format:check com a versão fixada quando o ambiente permitir; se não permitir, registrar o bloqueio e tratar o CI como preflight obrigatório do draft, não como aprovação antecipada. Preservar a main até a homologação integral.

### Incidente pós-merge do PR #108

A execução pré-merge [48947577680](https://github.com/renanmoraiss/NTC-Website/actions/runs/48947577680) aprovou os seis jobs e sete artefatos. O status externo Vercel falhou por api-deployments-free-per-day, não por teste de código; não integra os seis jobs obrigatórios. A execução pós-merge [48958998228](https://github.com/renanmoraiss/NTC-Website/actions/runs/48958998228), main fe09539e, reprovou Windows (101/102 E2E) e gate, com cinco artefatos. Interromper etapas dependentes do CMS até correção homologada.

O trace do artefato 16609829286 mostra Ctrl+End seguido de scrollTop 3445 e valor de progresso persistente 0,9140355531971345 (esperado 1). O screenshot confirma rodapé parcialmente visível. A foto de destaque da Home 4fbc3779a94f6120d238.png declarava 682 x 341, mas tanto a imagem WebP servida no trace quanto o cabeçalho IHDR do PNG original confirmam 683 x 715. A requisição lazy da foto iniciou antes de Ctrl+End e terminou depois da tecla, quando a proporção intrínseca substituiu a reserva incorreta. A altura do conteúdo aumentou; a barra registrou a posição relativa e não chegou a 100%. Não atribuir a falha a timeout de runner ou ao CMS.

Correção: alterar exclusivamente width e height da referência editorial incorreta para 683 e 715, sem modificar arquivo de mídia, textos, identidade visual, URL ou manifesto de integridade. Outra ocorrência da mesma imagem já possuía as dimensões corretas. Comparação estrutural do JSON confirma apenas dois valores alterados. Adicionar teste de integração que lê o IHDR do PNG local e compara as dimensões usadas pelo extrator. Preservar integralmente o teste Playwright original, incluindo Ctrl+End, precisão 3, timeout e retries. Não alterar workflows, dependências, regras de merge ou política de evidências. A comprovação do comportamento no Chromium e da formatação depende do CI integral da correção e pós-merge; não repetir o CI anterior para mascarar o defeito.

### Incidente pós-merge do PR #155 — dependência externa do runner

Execução [49656358495](https://github.com/renanmoraiss/NTC/actions/runs/49656358495), tentativa 1, main 37b37c0f107a3ffa40ed0d139918ff5b5d37eb6d: job quality falhou antes de executar E2E, na instalação `npx playwright install --with-deps chromium`. Runner ubuntu-latest resolveu para ubuntu-26.04; APT recebeu HTTP 403 de packages.microsoft.com/ubuntu/26.04/prod/dists/resolute/InRelease e encerrou com código 100. Não há evidência de falha funcional no Linux E2E, pois foi omitido; quatro jobs passaram, gate falhou e browser-evidence Linux não foi emitido. CMS foundation confirmou retenção protegida, poda repetida, restauração e proveniência. Reexecução dos jobs falhos solicitada na mesma execução, tentativa 2, para distinguir indisponibilidade transitória; não constitui aprovação antecipada.

Correção candidata: fixar os cinco runners Linux em ubuntu-24.04 LTS, evitando migração implícita de versão de distribuição via ubuntu-latest. Preservar instalação completa do Chromium, auditorias, timeouts, retries zero, seis jobs e sete artefatos; guard passa a exigir a versão explícita. Não desativar repositórios, verificação de assinaturas ou gate. A mudança reduz variabilidade, não elimina indisponibilidade de rede/repositório; exigir homologação integral do PR e pós-merge. Atualização futura da distribuição exige revisão e testes explícitos.

Desfecho do incidente #155: tentativa 2 da execução 49656358495 aprovada. Correção #156 integrada em 524d4f4c7fbba32183868fb9e58630d88ee69d0c, execução 49660001273, seis jobs e sete artefatos disponíveis; Linux quality 152955696232 registrou Ubuntu 24.04 e 102 E2E aprovados. CMS foundation 152955695728 repetiu a prova de retenção e proveniência. Artefatos conferidos por metadados, não por abertura individual nesta revisão. Falha original preservada; retomada de R03 autorizada pela homologação pós-merge.

### Incidente PR #163 — fonte APT de terceiro no runner Ubuntu LTS

Execução 49706631719, head 4e3bcfb674fd472b2a528bfa7bb29604946eb72c: quality Linux e Windows passaram o contrato editorial, apresentação administrativa e 102 E2E por plataforma; Windows também passou as duas repetições de cinco casos. PostgreSQL e CMS admin HTTP aprovados. CMS foundation 153117009107 falhou antes da preparação/persistência: APT retornou 403 de packages.microsoft.com/ubuntu/24.04/prod/dists/noble/InRelease e exit 100. Gate 153118871308 recusou; seis artefatos presentes, cms-persistence-evidence ausente. Recorrência do incidente #155 apesar da versão LTS fixada. Não classificar como falha funcional nem homologar testes não executados.

Correção candidata: os três jobs Linux que instalam Chromium usam helper restrito a GitHub Actions Ubuntu 24.04. Mantém fonte Ubuntu instalada na imagem e assinaturas existentes, configura temporariamente Dir::Etc::sourcelist e sourceparts para não consultar feeds de terceiros durante a instalação; confirma configuração efetiva via apt-config, executa o mesmo Playwright install --with-deps chromium e remove somente a configuração temporária no EXIT (também em falha/sinal tratável). Não editar fontes da imagem, desativar assinatura, aceitar pacote inseguro, omitir dependências, aumentar timeout ou tolerar falhas. Windows permanece inalterado. Guard exige três chamadas e instalação completa. A exclusão temporária de feeds de terceiros substitui a mitigação insuficiente de apenas fixar Ubuntu; não é política de APT de produção. Se a imagem não apresentar ubuntu.sources ou a fonte oficial falhar, interromper. CI integral no novo head obrigatório. Sem alterar as provas do CMS ou política de merge.
