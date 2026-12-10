# CMS — transição controlada para Payload-first

Estado: plano aprovado para execução incremental, sem autorização de produção. Ver [ADR 001](adr-001-payload-first.md).

## Referência preservada

O commit [1db61a7](https://github.com/renanmoraiss/NTC-Website/tree/1db61a73875cc31b795d77ce6d17141e5c298886) preserva os experimentos até o PR #97. O CI pós-merge [48642255815](https://github.com/renanmoraiss/NTC-Website/actions/runs/48642255815) concluiu com seis jobs aprovados e sete artefatos disponíveis na revisão de 10/12/2026. A referência Git preserva código e documentação; artefatos de CI têm retenção limitada. Não reescrever histórico, apagar banco, importar contas de teste ou executar migrations de descarte em ambiente existente.

## Inventário inicial

- Reutilizar experiments/cms-foundation e experiments/cms-admin como ponto de partida funcional. O painel experimental segue isolado, exclusivamente local/sintético, sem MFA/RBAC definitivos.
- Reavaliar experiments/cms-identity: preservar matriz de autorização, vetores TOTP, cenários negativos e de concorrência que continuem relevantes. Não importar automaticamente suas migrations, conta paralela, roles de capacidade ou adaptadores de sessão.
- Encerrar evolução de experiments/cms-authority. Os componentes de reserva, reconciliação, autoridade e transporte são pesquisa arquivável, não dependências do runtime futuro.
- Preservar scripts de CI, testes do frontend, verificações de independência do WordPress, auditoria e contratos de evidência nesta entrega. Inventariar imports, scripts npm, fixtures, jobs, documentação e caminhos de configuração antes de retirar qualquer arquivo em PR posterior.
- Os documentos cms-identity, cms-payload-rbac, cms-payload-framework, cms-account-provisioning, cms-database-privileges e cms-mfa-* anteriores descrevem o desenho experimental histórico. Em caso de divergência, prevalece ADR 001. Não executar instruções antigas como configuração de produção.

## Sequência de implementação

### 03A — formalização

Este PR registra o ADR, roadmap e precedência documental. Sem alterações de código, lockfiles, migrations, workflows ou dados. Homologar com os seis jobs e sete artefatos atuais, inclusive pós-merge.

### 03B — identidade nativa e RBAC

Primeira entrega funcional: revisar o contrato da versão fixada do Payload, estabelecer uma única coleção autenticável users e matriz de acesso por papel/estado/autoria, com configuração fechada e fixtures sintéticas. Preservar o painel 02B e seus testes até integrar o novo fluxo em ambiente descartável. Conferir bootstrap e todos os caminhos de login, recuperação, verificação de e-mail, refresh, sessão, alteração de papel e suspensão. Não liberar credenciais institucionais ou acesso público administrativo sem MFA.

Segunda entrega: testar login e logout reais, cadastro restrito, revogação e último administrador, incluindo concorrência em mudanças críticas. A sessão autenticada por senha não satisfaz a política de produção. Reutilizar mecanismos nativos e restringir Local API; não criar projeção ou IdP paralelo.

### 03C — MFA e Recovery Codes

Avaliar extensão/biblioteca mantida e compatível com a versão fixada, sem selecionar fornecedor por antecipação. Avaliar integração institucional oficialmente suportada se disponível. Se a opção nativa/externa não atender, implementar apenas a extensão mínima necessária. Demonstrar que MFA é condição para acesso pleno em todas as rotas e operações, inclusive refresh e reset de senha. Implementar inscrição, prova TOTP, replay, recuperação de uso único, proteção de segredo e revogação. Executar testes reais de concorrência e negativos. Nenhum acesso sem MFA por fallback.

### 03D — auditoria, abuso e operação

Auditoria restrita, limites de tentativas, sessão e desligamento seguro, guias de operação e restauração inicial. Testar ausência de credenciais em logs, proteção de campos, limites por conta e origem e consistência de alterações relevantes. Iniciar rotina de backup e primeiro ensaio de restauração do ambiente sintético; comprovação final com banco e mídias na fase 09.

## Substituição de cobertura

Não retirar checks apenas porque pertencem ao desenho anterior. Mapear cada propriedade de segurança à cobertura nova antes de desativar testes que ainda a demonstram. Testes específicos de dupla reserva, epochs, orçamento e autoridade podem deixar o gate somente quando a remoção de seu requisito e de suas dependências estiver documentada em PR de transição separado. Não manter contagens artificiais nem declarar cenários antigos como executados após sua retirada.

Cobertura mínima de destino:

- Identidade única, cadastro controlado, proteção de administrador, papel/estado/autoria e acesso negado por padrão: testes de configuração, HTTP e concorrência em PostgreSQL.
- Sessão, MFA e recovery: login real, ausência de bypass por REST/Local API/Server Actions/refresh, códigos de uso único, expiração, revogação e disputa concorrente.
- Auditoria e abuso: eventos relevantes, proteção de dados, falhas e limites efetivos; testes de operações persistidas.
- Conteúdo, uploads e privacidade: autorização sobre rascunhos, versões, preview, arquivos e publicação; regressões de URLs e acessibilidade.
- Backup e restauração: evidência de banco e mídia, integridade, chaves disponíveis sob custódia e invalidação de credenciais restauradas; relatório de RPO/RTO medidos.

Manter seis jobs e sete artefatos até alteração explícita da política, acompanhada de teste dos contratos do gate e do verificador de evidências. Validar o CI pré e pós-merge. O objetivo é equivalência ou melhora das propriedades relevantes, não equivalência numérica de suites de arquiteturas diferentes. Qualquer redução deliberada de controle precisa de autorização específica, justificativa e avaliação de risco.

## Fora do escopo desta transição inicial

Deploy, DNS, contratação de KMS ou storage, alteração de proteção do GitHub, uso de dados institucionais, migração destrutiva e abertura do painel pela internet. A transferência de responsabilidade institucional, política final de retenção, infraestrutura de produção e recuperação devem ser aprovadas pelos responsáveis antes do lançamento.

## Critério para avançar

Após o ADR estar homologado na main, iniciar 03B. Não iniciar a antiga etapa 03C.2B.3B.5D. O novo fluxo não estará pronto para produção até MFA, RBAC, revogação, recovery, auditoria, abuso, uploads, publicação e restauração terem evidência própria. A aprovação da arquitetura não substitui essa homologação.
