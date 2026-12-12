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

## 03B.2A — prova nativa com PostgreSQL

A extensão de esquema é SQL explícito, exclusiva do banco descartável ntc_cms_poc do runner hospedado. É aplicada após todas as verificações históricas da foundation, em transação, sobre tabelas de usuários e sessões vazias. Não integra o catálogo de migrations, não habilita push automático e não é copiada para o painel 02B. Não é uma migration para bancos existentes.

A revisão do código da versão v3.94.2 confirma que registerFirstUserOperation usa criação privilegiada e autoverifica a primeira conta; portanto, manter endpoints e painel fechados até existir bootstrap controlado. A operação nativa de verificação usa o token oculto, limpa-o e marca o usuário como verificado. A estratégia JWT consulta a sessão persistida e logoutOperation remove a sessão correspondente. Referências fixadas:

- [Registro inicial](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/operations/registerFirstUser.ts)
- [Verificação de e-mail](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/operations/verifyEmail.ts)
- [Estratégia JWT](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/strategies/jwt.ts)
- [Logout](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/operations/logout.ts)

O teste native-auth-ci.mjs usa credencial aleatória efêmera e endereço sintético, desativa envio de e-mail e não publica tokens. A única criação privilegiada é a fixture fixa, sem parâmetros externos, após verificar que o banco não contém contas. O roteiro exige recusa de criação sem privilégio, segundo registro inicial, login antes da verificação, token inválido e repetição sequencial, senha incorreta, alteração de papel e leitura sem privilégio. Exige login e reconhecimento JWT reais, negação de acesso pleno por senha, logout e rejeição do token anterior. O runner confirma por SQL uma conta verificada, token de verificação nulo, zero sessões e preservação do histórico original; o contêiner e seu volume são removidos pelo trap existente.

Esta entrega não implementa bootstrap administrativo de produção, verificação por entrega de e-mail, concorrência de bootstrap ou verificação, recuperação de senha, refresh, suspensão com revogação ou proteção do último administrador. A prova é pela Local API e operações internas reais, não HTTP. A configuração continua fechada e não concede acesso pleno por senha. O próximo incremento deve tratar bootstrap transacional, migration definitiva e integração HTTP descartável; depois, transições de conta, recuperação e revogação com testes concorrentes. A aprovação depende do CI pré e pós-merge; o código da dependência revisado não substitui execução.

### Revisão após as falhas do PR #100

A execução 48905037107 falhou por delimitador PL/pgSQL incompleto. A execução 48905979456 passou a aplicar o SQL, mas falhou no provisionamento; o diagnóstico original não identificava a suboperação. A revisão do adaptador e das dependências fixadas to-snake-case 1.0.0, to-space-case 1.0.0 e to-no-case 1.0.2 identificou a coluna física incorreta: o campo _verificationToken é convertido em _verificationtoken, não _verification_token. Corrigir tanto a fixture quanto a consulta final; não alterar o contrato nativo.

A prova agora compara os nomes físicos de users e users_sessions derivados pelo adaptador com o catálogo PostgreSQL, incluindo tipos enum e nulabilidade obrigatória, antes de provisionar. O diagnóstico registra subetapa fixa e classes, SQLSTATE e status de uma lista fechada; não inclui mensagem, stack, parâmetros, registros ou tokens. Testes cobrem o delimitador, o nome físico e a filtragem de erro. A homologação ainda depende de execução real completa; a causa exata da segunda falha não ficou registrada nos logs antigos.
