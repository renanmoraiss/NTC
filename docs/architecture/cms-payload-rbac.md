# CMS — fronteira de autorização Payload (03B.3A)

> Referência experimental histórica. O [ADR 001 — Payload-first](adr-001-payload-first.md) substitui a decisão de identidade paralela e o planejamento de integração abaixo. Os testes permanecem ativos durante a transição; não usar este desenho como arquitetura de produção.

Estado: 113 testes de identidade e 354 testes de regressão aprovados no Windows; PR #67 integrada com CI pós-merge 47688246743 aprovado. O painel 02B continua isolado e não é um painel RBAC.

## Decisão

A identidade autoritativa será `ntc_identity.accounts`, não a coleção de usuários nativos do Payload. A futura projeção `identity-projections` vinculará o UUID institucional a um registro interno necessário ao Payload. Não duplicar papéis, credenciais ou decisões de sessão na projeção. A criação, sincronização e constraints da projeção exigem desenho transacional e migrations próprias; não existem nesta entrega.

O adaptador `payload-authorization.mts` recebe um resolvedor de sessão verificada e um carregador de autoria, ambos internos ao servidor. Por padrão devolvem ausência de identidade/recurso. Requer correspondência entre conta e sessão, versão de segurança decimal canônica dentro de bigint, conta ativa, MFA, revogação explicitamente nula e expirações absoluta e por inatividade ainda válidas. Datas são milissegundos Unix inteiros. Usa a matriz 03A; autoria é consultada pelo identificador do recurso, não recebida do cliente. Erros negam acesso. Não guarda cache de decisões.

O resolvedor é uma fronteira confiável ainda não implementada: deve verificar a credencial opaca, consultar estado atual e fornecer dados autoritativos. Os objetos usados nos testes são fixtures, não provas de sessão. A comparação de dados não substitui verificação criptográfica, autenticação nem transação. Escritas críticas exigirão revalidação atômica; nenhuma escrita editorial é habilitada aqui.

## Revisão da versão fixada

Payload v3.94.2: o fluxo registerFirstUserOperation verifica disableLocalStrategy, mas no fluxo nativo cria conta via overrideAccess: true. As operações locais find/update têm overrideAccess=true por padrão. O sanitizador adiciona endpoints de autenticação e CRUD a menos que endpoints=false. As estratégias são executadas até uma retornar usuário. handleServerFunctions inicializa a requisição e despacha funções internas; não assumir que esconder a interface impede chamadas.

Fontes versionadas:

- [registerFirstUser.ts](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/operations/registerFirstUser.ts)
- [find.ts](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/collections/operations/local/find.ts)
- [update.ts](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/collections/operations/local/update.ts)
- [sanitize.ts](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/collections/config/sanitize.ts)
- [executeAuthStrategies.ts](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/executeAuthStrategies.ts)
- [handleServerFunctions.ts](https://github.com/payloadcms/payload/blob/v3.94.2/packages/next/src/utilities/handleServerFunctions.ts)

## Configuração fechada

`payload-closed-boundary.mjs` fornece fragmento experimental: coleção de projeções explícita, painel e GraphQL desabilitados, endpoints da coleção desabilitados, estratégia local e API keys desabilitadas, estratégia customizada que sempre retorna usuário nulo, CRUD, unlock, readVersions e acesso aos campos sensíveis negados. Não é importado pelo runtime 02B, não abre servidor, não altera banco e não usa getPayload. Os testes Node verificam o contrato do fragmento, não a configuração sanitizada pelo framework.

Não expor a Local API bruta a entradas de usuário; em operações autorizadas usar overrideAccess:false e requisição construída no servidor. O fragmento não impede código privilegiado de chamar overrideAccess:true. Antes da abertura do painel, auditar também endpoints globais e internos, Server Actions, operações de versões/rascunhos, jobs e acesso direto ao banco. Validar a configuração real sanitizada e rotas HTTP, não somente objetos JavaScript.

## Ordem de integração

03B.3A: adaptador e contrato de configuração fechada, testes de negação. 03B.3B: [verificar configuração sanitizada do Payload](cms-payload-framework.md) e integração isolada sem acesso administrativo. 03C/03D: MFA, credenciais e sessões reais, revalidação transacional, auditoria, logins PostgreSQL restritos e testes integrados. A ativação de acesso real depende dessas garantias; não usar flags de desenvolvimento ou usuários sintéticos para simular MFA no runtime.

Executar `npm run test:cms-identity` e as quatro verificações de regressão do repositório. Nenhuma migration, dependência ou alteração de configuração do painel 02B nesta etapa.
