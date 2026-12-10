# ADR 001 — CMS Payload-first e segurança proporcional ao risco

- Estado: aprovado pelo mantenedor em 10/12/2026; formalização em PR.
- Escopo: arquitetura alvo do NTC CMS, não autorização de publicação.
- Referência anterior: [main homologada após PR #97](https://github.com/renanmoraiss/NTC-Website/tree/1db61a73875cc31b795d77ce6d17141e5c298886), [CI pós-merge 48642255815](https://github.com/renanmoraiss/NTC-Website/actions/runs/48642255815).

## Contexto e decisão

O NTC é um núcleo tecnológico universitário da UNIFEI. O CMS serve um único site institucional, com poucos operadores e rotatividade de desenvolvedores e bolsistas. Não há requisito de alta disponibilidade distribuída, múltiplas regiões, multi-tenancy ou volume de operações financeiras. A recuperação precisa ser executável por mantenedores futuros sem conhecimento especializado dos experimentos.

Adotar um monólito modular Next.js/TypeScript + Payload CMS com um banco PostgreSQL de aplicação, armazenamento persistente de mídia, segredos protegidos fora do banco e Git, HTTPS e controles de acesso no servidor. A coleção autenticável users do Payload será a única fonte de identidade. Usar os mecanismos nativos de senha, sessão, login/logout, recuperação e verificação de e-mail, access control, versões, drafts e uploads. Complementar somente lacunas comprovadas na versão fixada. Não implementar IdP paralelo, projeção de identidade, serviço de sessão concorrente ao nativo nem infraestrutura criptográfica distribuída própria.

Prioridades: impedir acesso administrativo indevido, publicação maliciosa, perda de conteúdo, escalada de privilégios e acesso de ex-bolsistas; reduzir exposição a vulnerabilidades, abuso, uploads maliciosos e vazamento de dados. A simplicidade reduz componentes a operar, não a exigência de segurança.

A aprovação do mantenedor cobre a mudança de arquitetura e desenvolvimento incremental. Não cobre publicação oficial, contratação, mudança de DNS, regras administrativas do GitHub ou descarte de dados existentes.

## Decisões por componente

### Manter

- Fundação e painel experimental do Payload, PostgreSQL, TypeScript, testes de regressão, instalação estrita, auditoria de dependências e CI com gate obrigatório.
- Três papéis: administrator, editor e author; autoria atribuída pelo servidor, autorização negada por padrão, proteção do último administrador ativo.
- MFA obrigatório para toda conta com acesso administrativo, TOTP, recuperação de uso único, consumo atômico, revogação de sessões, proteção contra abuso e auditoria.
- Proteção criptográfica dos segredos TOTP, versão de chave, rotação e recuperação documentadas; avaliar biblioteca madura em vez de manter primitivas próprias.
- Backups coordenados de banco e mídias, recuperação comprovada, documentação e transferência institucional de acessos.

### Simplificar

- Cadastro administrativo sem autoinscrição pública; aproveitar verificação de e-mail e recuperação nativa. Convites somente se necessários ao fluxo escolhido, com token aleatório, expiração e consumo único.
- Um banco e uma coleção autenticável; privilégios de migrations separados dos de runtime. Sem roles por cada operação criptográfica.
- Sessões nativas revogáveis, com complementos mínimos para estado de conta, confirmação de MFA vinculada à sessão e expiração por inatividade se a versão não oferecer esses controles. Não confiar em uma flag de usuário ou claim sem revalidação.
- MFA por extensão suportada ou integração pequena, sem segunda plataforma de autenticação. Primeiro validar compatibilidade, cobertura de endpoints e manutenção da alternativa. Consultar a disponibilidade de autenticação institucional com MFA uma vez, sem presumir suporte ou bloquear o projeto por isso.
- Módulo pequeno de proteção de segredo com AEAD, nonce seguro e identidade/versionamento de chave; chave de criptografia dedicada distinta do segredo de assinatura de sessão, mantida em armazenamento protegido fora do banco. Definir limites adequados ao algoritmo e volume, rotação e restauração. Não confundir esta decisão com usar o provedor efêmero experimental em produção.
- Auditoria protegida contra alteração pela aplicação, não uma promessa de imutabilidade contra administrador do banco. Rate limiting por conta e origem, com persistência quando necessária; limites de pool e requisição convencionais.

### Encerrar a linha experimental

- Identidade autoritativa separada e sincronização de projeções.
- Registro de orçamento criptográfico com reservas duplas e protocolo de publicação em dois bancos.
- Autoridade independente de metadados, adaptadores SQL por capacidade, epochs e reconciliação externa.
- Gate especializado de operações criptográficas em voo e preparação de transporte/autorização remota.
- Etapa 03C.2B.3B.5D cancelada. Não desenvolver KMS próprio, protocolo distribuído de fencing ou split brain.
- Redis, Kubernetes, broker e microserviços fora do escopo atual. KMS gerenciado opcional se a infraestrutura institucional oferecer uma solução simples, adequada e operável.

## Contratos de segurança que não podem regredir

### Autenticação e autorização

A versão atualmente fixada deve ser verificada no código, configuração sanitizada e HTTP real. A documentação corrente do Payload não substitui essa evidência. Autenticação por senha isolada não concede acesso administrativo pleno. Nenhum caminho REST, Local API, Server Action, refresh, cookie, header, JWT, reset de senha, registro inicial, versão, preview ou upload pode contornar a política. Usar overrideAccess: false e contexto autenticado do servidor nas operações em nome do usuário; usos privilegiados precisam de fronteira explícita e teste.

Desabilitar cadastro público, API keys e GraphQL inicialmente; bootstrap administrativo controlado, sem credenciais fixas. Autor pode criar, editar e submeter próprios rascunhos; editor pode revisar e publicar; administrador também administra contas e segurança. Proteger campos sensíveis e não aceitar papel, autoria, estado ou confirmação MFA enviados pelo cliente. Suspensão, rebaixamento e recuperação exigem invalidação efetiva das sessões afetadas. Não afirmar que um hook ou ocultação de interface é suficiente.

### MFA, sessões e recuperação

TOTP com biblioteca avaliada e vetores RFC; segredo cifrado com autenticação, sem impressão em logs. Janela pequena, reuso de timestep recusado atomicamente e desafio de uso único ligado à sessão pré-MFA, usuário e finalidade. Código errado, expirado ou repetido não cria sessão plena. Sem MFA falso por flag de desenvolvimento. Validar concorrência em PostgreSQL real, não apenas mocks.

Recovery Codes aleatórios de alta entropia, exibidos uma vez, armazenados como verificadores, consumo atômico e regeneração invalidando todos os anteriores. Reset de MFA exige verificação de identidade, revogação de sessões, auditoria e reinscrição; não permite bypass permanente. Política inicial proposta: dez códigos, cinco tentativas por desafio de cinco minutos, cinco tentativas de senha e bloqueio de quinze minutos; sessão absoluta de oito horas e inatividade de trinta minutos. Validar adequação e suporte nativo antes de fixar parâmetros de produção.

### Operação e dados

TLS, cookies seguros, CSRF, origem confiável, cabeçalhos de segurança e proteção contra abuso. Limites de uploads, validação de tipo e conteúdo, armazenamento não executável, sem exposição de rascunhos ou mídias privadas. Revisar privacidade e retenção com a instituição.

Auditar mudanças de papel/estado, autenticação, MFA, recovery, sessão e publicações/exclusões relevantes com ator, ação, alvo, data e resultado; não registrar credenciais, tokens ou segredos. Mudanças sensíveis e registro de auditoria devem ser consistentes; falhas de login devem ser registradas sem tornar logs um canal de enumeração ou DoS.

Planejar backup desde a primeira fase funcional: banco e mídia em cópias coerentes, protegidas, fora do servidor e com custódia separada das chaves. Meta inicial sujeita à aprovação operacional: backup diário, retenção de trinta dias, RPO de 24 horas e RTO de quatro horas. Testar restauração em ambiente isolado e medir os resultados. Restaurar com serviço desligado; revisar contas e papéis regressivos, invalidar sessões e códigos de recuperação restaurados, avaliar reinscrição de MFA e criar chave nova para futuras cifras quando necessário. Preservar chaves antigas somente pelo período necessário para dados e backups autorizados. Não reabrir tráfego antes da validação.

## Alternativas e consequências

Manter o desenho anterior exigiria dois bancos, custódia independente, coordenação de recuperação, autenticação serviço a serviço e manutenção especializada sem benefício proporcional demonstrado. O KMS gerenciado pode reduzir exposição de material e simplificar custódia quando já suportado, mas não é pré-requisito para desenvolver o CMS. Uma solução de identidade institucional pode substituir autenticação local se suportar os requisitos e reduzir manutenção; não introduzir uma fonte de identidade paralela.

Aceitamos a dependência explícita do Payload para funções que ele já mantém. A solução ainda exige revisão de integração, segurança de aplicação e operação disciplinada. O foco passa de contagens acumuladas de testes para evidência das propriedades do runtime real, sem enfraquecer checks durante a transição.

## Transição

Seguir o [plano de transição](cms-payload-first-transition.md) e o [roadmap ativo](ntc-cms-roadmap.md). Os documentos e experimentos antigos são referências históricas, não requisitos de produção. A implementação antiga não foi integrada ao painel nem ao site público. Não remover suites obrigatórias ou dados neste ADR. Qualquer substituição de cobertura deve ocorrer em PR explícito, com evidências equivalentes ou melhores para os riscos mantidos e revisão do novo escopo.

## Referências

- [Payload — Authentication Overview](https://payloadcms.com/docs/authentication/overview)
- [Payload — Authentication Operations](https://payloadcms.com/docs/authentication/operations)
- [Payload — Custom Strategies](https://payloadcms.com/docs/authentication/custom-strategies)
- [Payload — Access Control](https://payloadcms.com/docs/access-control/overview)
- [Payload — Local API e Access Control](https://payloadcms.com/docs/local-api/access-control)
- [OWASP — MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)
- [OWASP — Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
