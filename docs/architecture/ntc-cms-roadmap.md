# NTC Website 2.0 — roadmap ativo

Arquitetura Payload-first aprovada pelo mantenedor em 10/12/2026. Ver [ADR 001](adr-001-payload-first.md) e [plano de transição](cms-payload-first-transition.md). A aprovação autoriza desenvolvimento incremental, não publicação no domínio oficial.

## Princípios

- Preservar o site público, URLs, acessibilidade, identidade visual e independência do WordPress legado.
- Priorizar KISS e YAGNI, segurança proporcional ao risco institucional e manutenção por uma equipe pequena com rotatividade.
- Usar os recursos nativos do Payload antes de criar abstrações próprias. Separar conteúdo editável de design; editores não modificam código, templates ou CSS.
- Documentar instalação, manutenção, custódia de acessos, recuperação e futura transferência institucional. O repositório permanece inicialmente com o desenvolvedor.

## Arquitetura alvo

Monólito modular Next.js/TypeScript + Payload CMS com área pública e painel autenticado. Um PostgreSQL de aplicação para conteúdo, relações, versões, contas e estado de segurança. Mídia em armazenamento persistente; segredos protegidos fora do banco e do Git. Frontend consome somente conteúdo publicado e validado, sem executar HTML arbitrário.

A coleção users do Payload será a fonte única de identidade. Papéis administrator, editor e author; acesso negado por padrão e autorização por operação no servidor. MFA TOTP, Recovery Codes, revogação, auditoria, proteção contra abuso, validação de uploads e restauração testada são critérios de homologação. Não introduzir IdP, segundo banco de autoridade criptográfica ou protocolo distribuído próprio.

## Marco obrigatório de padronização TypeScript (TS01–TS04)

Diretriz confirmada pelo mantenedor em 16/12/2026: TypeScript é a linguagem definitiva de todo código de aplicação do NTC, incluindo frontend, painel, APIs, serviços, identidade, autorização e contratos. A implementação experimental JavaScript não define o runtime definitivo. Não adiar a decisão até o lançamento: concluir este marco após as remediações estruturais e antes da fase 08, sem substituir os bloqueios R01–R06 ou a reavaliação dos demais achados.

- TS01 — Inventário por domínio: classificar fontes .js/.jsx/.mjs, dependências, fronteiras Node/Next/Payload, código gerado e provas históricas; definir configuração de compilação e resolução de módulos, e lista fechada de exceções justificadas.
- TS02 — Contratos e infraestrutura: tipos compartilhados de conteúdo, identidade, sessão e erros; entradas externas como unknown e validação real em runtime; tipos gerados pelo Payload e consultas PostgreSQL verificadas. Configurar strict e noEmit, impedir any explícito não justificado e supressões indiscriminadas. Integrar verificação obrigatória ao CI Linux e Windows.
- TS03 — Conversão incremental de aplicação e testes ativos por domínio: APIs e serviços, autenticação/autorização, painel TSX, conteúdo/mídia e provas. Preservar comportamento, contratos HTTP, transações, schema, digests, acessibilidade e contagens de regressão; cada PR de conversão isolado de mudanças funcionais. Remover implementação substituída, sem manter dois runtimes.
- TS04 — Homologação: inventário residual sem JavaScript de aplicação próprio fora de exceções aprovadas, strict e typecheck obrigatório em todo código ativo, testes de segurança/persistência/browser aprovados, build Next/Payload e auditoria do commit exato. Validar a integração pública somente depois.

SQL, YAML, JSON, CSS, scripts auxiliares justificados, arquivos gerados e referências históricas imutáveis não exigem conversão artificial. Não reescrever migrations ou evidências antigas para satisfazer contagem de extensões. Nenhuma flexibilização de teste, segurança ou governança para atingir a meta. O marco não autoriza deploy/DNS. A conversão começa em PR próprio; este registro não afirma que TS01–TS04 foram executados.

### Antecipação controlada da preparação TS01/TS02

A preparação da padronização pode avançar em paralelo a R04–R06, sem declarar as remediações encerradas. O [inventário inicial TS01](typescript-transition-inventory.md) e seu manifesto por caminho registram a base exata e a classificação candidata. Conversão de cada domínio em PR próprio, após estabilização funcional; TS04 e resolução dos bloqueantes continuam obrigatórios antes da fase 08.

## Entregas incrementais

1. Preparação para produção: base do site, segurança, SEO e regressões. Base existente; autorização de lançamento permanece pendente.
2. Fundação CMS: compatibilidade Payload/Next/React/Node, migration inicial, painel experimental e persistência em PostgreSQL descartável. Base experimental existente.
3. Identidade e acesso:
   - 03A: ADR Payload-first e transição; preservar referência histórica e gates.
   - 03B: autenticação nativa, users, cadastro controlado, RBAC, sessões e desligamento de usuários.
   - 03C: MFA TOTP obrigatório, proteção de segredos, prevenção de replay, Recovery Codes e recuperação segura.
   - 03D: auditoria, proteção contra abuso, revogação e guias de operação; iniciar backup e restauração sintéticos.
4. Modelagem: notícias, páginas, laboratórios, equipamentos, equipe, publicações, parceiros e mídia.
5. Migração: importação idempotente do catálogo local, reconciliação de contagens, relações e URLs.
6. Interface administrativa: personalização do painel nativo, design NTC, idioma português e acessibilidade.
7. Fluxo editorial: rascunhos, revisão, publicação, histórico, prévias autenticadas e biblioteca de mídia.
8. Integração pública: adaptador de conteúdo publicado e testes de equivalência.
9. Homologação: segurança, desempenho, acessibilidade, backups reais de banco e mídia, recuperação comprovada e aprovação institucional.
10. Lançamento oficial: DNS, HTTPS, indexação, monitoramento, reversão e transferência de responsabilidade.

Estimativa preliminar: 18 a 28 PRs restantes a partir da revisão de arquitetura, ajustável conforme integração MFA, conteúdo e infraestrutura. Não é prazo, compromisso de quantidade ou critério de qualidade.

## Governança

Cada entrega usa branch, PR e revisão técnica. O mantenedor autorizou merges dos PRs do desenvolvimento do CMS pelo agente, conforme [política de homologação](engineering-ci.md). Exigir seis jobs e sete artefatos pré e pós-merge enquanto a política atual estiver vigente. Não alterar proteção da main, fazer deploy ou contratar serviços sem autorização separada. Não modificar CMS anterior, DNS, design ou conteúdo nesta etapa. A independência do WordPress permanece obrigatória.

Os experimentos de identidade paralela e autoridade criptográfica até PR #97 são referências históricas. A etapa 03C.2B.3B.5D foi cancelada. O [plano de transição](cms-payload-first-transition.md) define substituição de cobertura sem remoção prematura de testes. A frente transversal de [engenharia e homologação automatizada](engineering-ci.md) continua aplicável; as contagens experimentais não são metas do runtime definitivo.

A primeira subdivisão 03C.1 está descrita na [avaliação MFA e vínculo à sessão nativa](cms-native-mfa-evaluation.md). A prova de compatibilidade não substitui a implementação de TOTP, recovery, desafios e autorização, nem autoriza acesso administrativo.

A entrega agrupada 03D e os bloqueios operacionais antes da abertura do painel estão registrados em [cms-native-operations.md](cms-native-operations.md). A homologação experimental permite iniciar a modelagem de conteúdo, não publicar ou expor o CMS.

A fase 04 está especificada em [modelo de conteúdo institucional](cms-content-model.md). A prova de schema candidato é descartável; a fase 05 deve reconciliar fontes, URLs, relações e mídias antes de qualquer integração pública.

## Marco de revisão independente antes da fase 08

Ao concluir e homologar o fluxo editorial da fase 07, realizar auditoria independente do commit exato da main antes de integrar o CMS à superfície pública. O mantenedor poderá usar o ChatGPT Work com o modelo de raciocínio avançado disponível, em revisão inicialmente somente leitura. Escopo: aderência ao ADR Payload-first, simplicidade e fronteiras de produção/fixtures, autenticação/sessões/MFA, RBAC e isolamento, SQL/transações/concorrência, consistência de versões e publicação, direitos e integridade de mídia, recuperação e revogação, cobertura dos testes, qualidade, acessibilidade e dependências. Exigir achados reproduzíveis classificados por gravidade, caminhos/linhas e correções propostas, com distinção entre fatos e hipóteses. Nenhuma aprovação de produção decorre da revisão por IA. Resolver bloqueantes em PRs próprios e revalidar os gates antes da fase 08; repetir auditoria de lançamento na fase 09. Não transferir segredos, arquivos de produção ou dados pessoais para a revisão.

## Política de disponibilidade de mídia revisada pelo mantenedor

Todo upload tecnicamente válido efetuado por conta autorizada disponibiliza automaticamente a imagem na biblioteca editorial. O responsável institucional garante previamente a autorização de uso. Não exigir aprovação individual, segundo aprovador, documento ou ciclo de direitos. Preservar MFA, isolamento, validação e integridade, auditoria, controle administrativo opcional de retirada/restauração e revisão editorial do conteúdo. A publicação revalida disponibilidade e digest, não ciclo de direitos. Ver [política vigente](cms-media-availability-policy.md). A alteração não abre acesso público nem antecipa a Fase 08 ou a auditoria independente.

## Remediação da primeira auditoria independente

O marco de revisão foi realizado no SHA 9d0b1255c16a3ca8246572b07313e071b496705b após PR #143. A [matriz de remediação](cms-audit-remediation.md) registra os 48 achados e R01–R15. Não iniciar integração pública da Fase 08 até homologar R01–R06 e reavaliar os bloqueantes. O estado experimental aprovado não constitui prontidão de produção.
