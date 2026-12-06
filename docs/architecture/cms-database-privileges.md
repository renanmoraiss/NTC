# CMS — separação de privilégios (03B.2C)

Estado: migration 003, testes de privilégios simulados e 325 testes de regressão aprovados no Windows; PR #66 integrada com CI pós-merge 47685582599 aprovado. Sem integração ao painel ou deploy.

## Fronteira experimental

O banco e o esquema continuam sob propriedade de `ntc_cms_identity_poc`. A migration cria duas roles de capacidade NOLOGIN, sem senha, sem associação a outras roles, sem CONNECT e sem privilégios administrativos:

| Capacidade                    | Proprietário | Emissor | Consumidor |
| ----------------------------- | ------------ | ------- | ---------- |
| DDL e acesso direto aos dados | Sim          | Não     | Não        |
| Bootstrap                     | Sim          | Não     | Não        |
| Emissão e revogação           | Sim          | Sim     | Não        |
| Consumo                       | Sim          | Não     | Sim        |

Emissor: `ntc_cms_identity_issuer_poc`. Consumidor: `ntc_cms_identity_consumer_poc`. As duas roles são globais ao cluster, com nomes exclusivos; nenhuma é concedida a um login nesta etapa.

As três funções externas recebem SECURITY DEFINER, com proprietário não superusuário, search_path fixo em pg_catalog e pg_temp por último, e nomes qualificados. As demais funções permanecem invoker e não são executáveis pelas roles de capacidade. Não há SQL dinâmico nas funções de provisionamento. A migration retira EXECUTE de PUBLIC também como default de novas funções do proprietário neste banco. Novas migrations devem revisar privilégios explicitamente.

O emissor continua sendo um componente confiável: UUID e versão do ator não são prova de sessão ou MFA. Uma aplicação comprometida com capacidade de emissão pode apresentar a identidade de um administrador válido. Nenhuma dessas funções deve ser exposta diretamente a clientes ou usuários. A separação reduz acesso direto e superfície de operações, não resolve autenticação, isolamento contra o proprietário ou comprometimento completo do servidor.

## Execução e testes

A migration 003 exige banco local `ntc_cms_identity_poc`, migrations 001 e 002 aplicadas, esquema vazio e conexão como `postgres`. Cria as roles e altera permissões em uma transação. Falha se os nomes já existirem; não reaplicar depois de sucesso. Não modifica outros bancos ou roles existentes além das permissões do proprietário neste banco experimental.

O teste 003 usa a sessão administrativa local para simular cada role por SET LOCAL SESSION AUTHORIZATION, verificando current_user e session_user. A sessão originalmente autenticada como postgres pode recuperar seus privilégios; portanto o teste não comprova isolamento de uma conexão real de aplicação. Não usar essa técnica no runtime. As fixtures e o consumo são revertidos integralmente.

Os testes verificam negações explícitas de leitura, escrita, DDL, bootstrap, função auxiliar e operações cruzadas; verificam ainda emissão, revogação, consumo, replay e consistência do estado final. A migration valida a matriz de ACLs, ausência de associação e permissões de banco, proprietário e search_path das funções. O CI não executa PostgreSQL nesta revisão.

Antes de integrar o Payload, criar logins de serviço separados com credenciais próprias e grants mínimos, testar conexões reais, revisar privilégios herdados, logs, autenticação e revalidação de sessão. Não conceder membership do proprietário aos logins.

Referências: [SECURITY DEFINER](https://www.postgresql.org/docs/18/sql-createfunction.html), [SET SESSION AUTHORIZATION](https://www.postgresql.org/docs/18/sql-set-session-authorization.html).
