# CMS — 03B.1 identidade nativa fechada

Estado: implementação experimental inicial do [ADR 001](adr-001-payload-first.md), sem integração HTTP, migration ou autorização de produção. Base: Payload e adaptador PostgreSQL 3.94.2, conforme manifesto fixado da foundation.

## Contrato

- Coleção autenticável única users, estratégia local nativa, sessões nativas e verificação de e-mail configuradas.
- API keys, GraphQL, painel e endpoints da coleção desabilitados. Access control nega operações administrativas e CRUD inclusive para um ator que declara papel privilegiado.
- Campos obrigatórios role (administrator, editor, author) e status (active, suspended); sem defaults privilegiados, sem cópia intencional para JWT e sem escrita permitida pelo access control de campo.
- Limites propostos no ADR: cinco tentativas de login, lock de quinze minutos e token de oito horas. A duração do token não comprova expiração absoluta de sessão, inatividade ou revogação.
- A matriz alvo recebe fatos revalidados no servidor, exige conta ativa e prova MFA e restringe autoria com igualdade estrita de identificadores. Não está ligada aos callbacks de acesso e não autentica o ator.

A configuração é uma fábrica independente, exercitada apenas por testes. Nenhuma opção de ambiente habilita seu uso no painel 02B. Não existe novo caminho HTTP nem operação de provisionamento nesta entrega. A Local API privilegiada do Payload pode contornar access control; não chamar essa API em nome de usuário sem overrideAccess: false e fronteira de confiança revisada. Endpoints desabilitados não provam que operações internas de primeiro usuário, login e recuperação estejam bloqueadas.

## Matriz alvo

- Administrator: gestão de contas, auditoria, rascunhos, revisão e publicação.
- Editor: rascunhos, revisão e publicação, sem gestão de contas.
- Author: criação, leitura, edição e submissão dos próprios rascunhos, sem publicação.

A matriz não implementa transições editoriais, atribuição de autoria no servidor ou proteção transacional do último administrador. Essas propriedades exigem implementação e testes próprios antes de permitir mutações.

## Evidência e continuidade

A preparação da foundation copia a fábrica e os novos testes para a instalação descartável, e o runner existente payload-framework.test.mjs importa a nova suíte. O teste usa buildConfig real para verificar a configuração sanitizada, sem inicializar conexão ou aplicar migrations. Os testes unitários da matriz cobrem papéis, autoria, conta suspensa, ausência de MFA e ação desconhecida. Nenhuma suíte anterior, workflow ou dependência é removida.

A homologação do PR depende do CI completo e das sete evidências vigentes. Esta etapa não demonstra login, verificação de e-mail, recuperação, refresh, revogação ou concorrência reais. O próximo incremento deve investigar operações nativas da versão fixada, implementar bootstrap controlado e migration revisável em banco descartável e demonstrar os fluxos reais, incluindo desativação de conta, proteção do último administrador e ausência de bypass. Nenhuma sessão de senha concede acesso administrativo pleno; MFA permanece bloqueio de produção.
