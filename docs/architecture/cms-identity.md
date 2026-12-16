# CMS — identidade e acesso (Fase 03)

> Referência experimental histórica. O [ADR 001 — Payload-first](adr-001-payload-first.md) substitui a decisão de identidade paralela e o planejamento de integração abaixo. Os testes permanecem ativos durante a transição; não usar este desenho como arquitetura de produção.

Estado: 03A, 03B.1, 03B.2A/B/C e 03B.3A e 03B.3B integradas; 03C.1 inicia os fundamentos criptográficos do MFA. Não integrado ao painel, não autorizado para produção.

## Base e escopo

A fase 02B foi incorporada pela PR #61, com CI pós-merge aprovado. A preparação independente do painel experimental e seu fluxo HTTP foram homologados no Linux pela EA.6C (PR #81). O painel local continua usando a autenticação padrão do Payload, sem MFA ou RBAC definitivos. Não migrar contas experimentais para produção.

A identidade é institucional, com um único domínio de autorização do NTC. Não introduzir multi-tenancy, serviços externos ou dependências no site público.

## Contrato de autorização

Os papéis iniciais são administrador (`administrator`), editor (`editor`) e autor (`author`). Uma capacidade só pode ser considerada após a autenticação, confirmação da sessão vigente, conta ativa e MFA satisfeito. O ator normalizado e a autoria do recurso são carregados pelo servidor; nunca aceitar esses valores diretamente de parâmetros, cookies não validados ou corpo de requisição.

| Capacidade                                     | Administrador | Editor | Autor    |
| ---------------------------------------------- | ------------- | ------ | -------- |
| Acessar painel e criar rascunho                | Sim           | Sim    | Sim      |
| Convidar, alterar papel, suspender conta       | Sim           | Não    | Não      |
| Revogar sessão de outro usuário, ler auditoria | Sim           | Não    | Não      |
| Ler, editar e submeter rascunho                | Todos         | Todos  | Próprios |
| Decidir revisão e publicar                     | Sim           | Sim    | Não      |

A matriz é uma proposta inicial para revisão do mantenedor. O módulo puro `authorization.mts` verifica capacidades, não executa operações. A autorização de um rascunho exige autoria válida mesmo para administradores. Capacidade editorial não implica aprovação de uma transição: estado do conteúdo, revisão, conflitos e publicação serão definidos na fase editorial. Criação deve atribuir autoria no servidor; alteração de autoria não é permitida por essa matriz.

Nenhuma capacidade autoriza leitura de hashes, segredos MFA, tokens, códigos de recuperação ou alteração direta de campos de segurança. Ações desconhecidas, papéis inválidos, contas não ativas e ausência de MFA são negados. Acesso público ao conteúdo publicado e fluxos de recuperação e autenticação pré-MFA ficam fora deste contrato.

## Invariantes para as próximas entregas

- Provisionamento por convite de uso único e expiração; bootstrap administrativo explicitamente autorizado, sem cadastro público. Impedir remoção, suspensão ou rebaixamento do último administrador ativo dentro de transação.
- Identidade estável independente do e-mail; unicidade canônica no banco e alteração de e-mail mediante fluxo verificado. Papéis e estado não são editáveis por atualização genérica de perfil.
- Sessões com identificação individual, expiração absoluta e por inatividade, revogação verificável no servidor e rotação após autenticação ou mudança de privilégio. Mudança de papel, suspensão, senha ou MFA invalida sessões conforme política. Revalidar operações críticas dentro da transação para evitar decisões obsoletas.
- MFA com TOTP, segredo cifrado sob chave separada, prevenção de replay por contador aceito atomicamente, recuperação de uso único com armazenamento de verificadores e proteção contra concorrência. Fluxos de inscrição e recuperação não equivalem a sessão administrativa plena.
- Limites de abuso persistentes e atômicos; mensagens sem enumeração de contas; nenhum segredo em logs, respostas ou auditoria.
- Auditoria append-only no caminho transacional das mudanças relevantes, com ator, alvo, ação, resultado, horário e correlação; sem credenciais. Separar privilégios de escrita e consulta e estabelecer retenção antes de produção.
- Acesso REST, server actions, interfaces administrativas e operações internas devem aplicar a mesma política. Verificar explicitamente os usos de Local API com overrideAccess e eliminar bypasses não autorizados.

## Entregas e critérios

03A: contrato puro de capacidades e testes de negação e autoria, sem mudanças no banco ou runtime.

03B: esquema de identidade e provisionamento, autorização integrada e migrations em banco isolado; testes de duplicidade, elevação de privilégio e último administrador. A [entrega 03B.1](cms-identity-persistence.md) inicia o esquema e suas invariantes, antes da integração ao runtime. A [entrega 03B.2A](cms-account-provisioning.md) adiciona convites. A [entrega 03B.2C](cms-database-privileges.md) separa capacidades de banco. A [entrega 03B.3A](cms-payload-rbac.md) prepara o adaptador e a configuração fechada. A [entrega 03B.3B](cms-payload-framework.md) verifica o processamento pelo framework.

03C: MFA, desafios, recuperação e proteção contra abuso; testes de consumo concorrente e replay. A [entrega 03C.1](cms-mfa-totp.md) define as primitivas HOTP/TOTP sem autorização de sessão. EA.7 foi homologada no PR #82. A [03C.2A](cms-mfa-persistence.md) acrescenta envelope criptográfico, persistência e consumo atômico do contador; a [03C.2B.1](cms-mfa-challenges.md) acrescenta a transação de desafios de uso único. A [03C.2B.2](cms-mfa-verifier.md) integra a prova criptográfica ao consumo transacional experimental. Não conectar ao painel antes de validar autorização primária, privilégios e limites de abuso.

03D: sessões e revogação, auditoria e testes integrados; decidir integração com autenticação do Payload após avaliar suas extensões e caminhos de bypass.

O painel de 02B segue experimental e não recebe permissões reais deste módulo até integração explícita. A condição `assurance: 'mfa'` é um dado interno esperado, não prova criptográfica. Testes puros não demonstram segurança de sessão, resistência a ataques concorrentes ou autorização efetiva das rotas. A homologação exige essas evidências em PostgreSQL e HTTP, além das verificações de regressão do site.
