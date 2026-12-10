# CMS — validação da fronteira no framework (03B.3B)

> Referência experimental histórica. O [ADR 001 — Payload-first](adr-001-payload-first.md) substitui a decisão de identidade paralela e o planejamento de integração abaixo. Os testes permanecem ativos durante a transição; não usar este desenho como arquitetura de produção.

Estado: PR #68 integrada; 26 testes do framework, 354 de regressão e CI pós-merge 48264737297 aprovados. A execução local E2E final passou 95/95 sem retries; timeouts anteriores não foram reproduzidos em ambiente limpo. Não é integração HTTP nem autenticação real.

O runner usa o Payload 3.94.2 e o adaptador PostgreSQL já fixados no lockfile da 02A. Processa a configuração via buildConfig e inicializa uma instância BasePayload com disableDBConnect, disableOnInit, cron desativado, geração automática de tipos desativada e telemetria desligada. O adaptador usa destino sintético em loopback, sem credenciais reais, com driver e método de conexão que recusam qualquer tentativa de conexão. Não executa migrations nem usa getPayload, servidor Next, conta institucional ou dados reais.

O preparador da 02A copia os quatro arquivos da fronteira e do teste para a instalação descartável. O CI de CMS Foundation roda o novo teste após instalação estrita e auditoria, sem PostgreSQL. Não há novas dependências nem alterações no lockfile.

## Evidências exigidas

- Configuração sanitizada: painel e GraphQL fechados, uma única coleção de autenticação, nenhum campo de credenciais nativas na projeção, API keys e sessões nativas desativadas.
- Estratégias registradas pelo framework: somente estratégia fechada customizada; nenhuma identidade retornada por credenciais sintéticas ou cabeçalhos forjados.
- executeAccess real: negação de todas as capacidades da coleção, inclusive com usuário fabricado, tanto com erro 403 quanto com disableErrors.
- Operações nativas: login, primeiro usuário, esqueci a senha, redefinição, desbloqueio e verificação de e-mail devem retornar Forbidden, mesmo quando o argumento overrideAccess é verdadeiro.
- Adaptador sem pool nem conexão ao final.

## Limites da evidência

O sanitizador adiciona o endpoint global /access mesmo quando endpoints=false na coleção. O Payload também adiciona coleções internas, e admin.disable não desativa por si só a REST API. Nenhuma rota ou Server Action é montada neste teste. Não alegar que todos os endpoints ou caminhos de bypass estão bloqueados.

O teste não chama CRUD com overrideAccess:true, não verifica refresh/logout nem tenta executar Server Actions. A Local API bruta continua sendo uma fronteira privilegiada; operações futuras devem passar por serviços explícitos com overrideAccess:false e identidade carregada no servidor. O teste não comprova login, MFA, revogação de sessão ou privilégio real de banco.

A projeção ainda não existe no banco. Antes de abrir o painel, concluir MFA, sessões, conexões de runtime e vínculo transacional da identidade, revisar APIs internas/globais e testar HTTP e operações persistidas.

## Reprodução no Windows

Usar uma nova pasta descartável preparada pelo script, sem copiar .env. Preservar as instalações anteriores. Executar instalação estrita, auditoria e `node --test payload-framework.test.mjs` com PAYLOAD_DISABLE_DEPENDENCY_CHECKER=true no processo de teste. Depois executar as quatro verificações gerais do repositório.

Referências versionadas: [BasePayload.init](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/index.ts), [sanitizeConfig](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/config/sanitize.ts), [getAuthFields](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/getAuthFields.ts), [executeAccess](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/executeAccess.ts), [init PostgreSQL](https://github.com/payloadcms/payload/blob/v3.94.2/packages/drizzle/src/postgres/init.ts).
