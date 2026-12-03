# CMS Foundation — prova de conceito isolada

Estado: implementação experimental, sem integração ao frontend e sem autorização de deploy.

## Decisão técnica

Testar Payload 3.94.2, adaptador PostgreSQL da mesma versão, Next 16.4.6 e React/React DOM 19.3.1. Não adotar a linha 4 em beta. O manifesto upstream de Payload 3.94.2 exige Node 24.22.3 ou posterior da linha 24; manter npm 11. A faixa de GraphQL 16 atende ao peer declarado e será fixada no lockfile experimental.

Referências: [instalação](https://payloadcms.com/docs/getting-started/installation), [manifesto versionado](https://github.com/payloadcms/payload/blob/v3.94.2/packages/next/package.json), [migrations](https://payloadcms.com/docs/database/migrations) e [Node 24.22.3](https://nodejs.org/en/blog/release/v24.22.3/).

## Isolamento

Os arquivos de `experiments/cms-foundation` são copiados para `.local/cms-foundation`, fora dos workspaces e ignorada pelo Git. Não modificar o manifesto ou lockfile do site. Não há rotas HTTP, painel administrativo, autenticação real, upload ou acesso ao conteúdo do NTC. A coleção sintética nega acesso por padrão; o teste usa autorização interna explícita apenas para os próprios registros. O segredo efêmero existe somente para inicializar a prova, não serve como segredo de produção.

## Etapa A — instalação e auditoria

Atualizar o Node dentro da linha 24 LTS e confirmar npm 11. Em checkout desta branch, executar a partir da raiz:

```powershell
node --version
npm.cmd --version
node scripts/prepare-cms-foundation.mjs
Set-Location -LiteralPath .local/cms-foundation
npm.cmd install --package-lock-only --ignore-scripts --engine-strict --strict-peer-deps --workspaces=false
npm.cmd audit --package-lock-only --audit-level=info
npm.cmd ci --engine-strict --strict-peer-deps --workspaces=false
npm.cmd ls payload @payloadcms/next @payloadcms/db-postgres next react react-dom graphql
npm.cmd test
```

Interromper ao primeiro erro. Não usar force, legacy-peer-deps, relaxamento de engines ou exceções de auditoria. O lockfile experimental deve ser revisado antes de executar scripts de dependências; não copiar automaticamente para o workspace público.

## Etapa B — PostgreSQL local descartável

Somente após aprovação da etapa A, criar um banco novo e exclusivo `ntc_cms_poc` e um usuário de mesmo nome, sem privilégios de superusuário, criação de roles ou outros bancos. Não reutilizar o banco de outro projeto. Usar PostgreSQL nativo local em 127.0.0.1:5432. Em `psql`, como administrador, executar separadamente:

```sql
CREATE ROLE ntc_cms_poc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
```

Definir a senha com o comando interativo `\password ntc_cms_poc`, sem incluí-la no histórico de comandos. Criar o banco:

```sql
CREATE DATABASE ntc_cms_poc OWNER ntc_cms_poc;
```

Se o banco ou role já existir, não sobrescrever nem reutilizar sem revisar. Copiar `.env.example` para `.env` na pasta experimental e preencher `NTC_CMS_POC_DATABASE_URL` com a URL PostgreSQL do usuário e banco descartáveis, usando senha codificada para URL. Não enviar o arquivo ou sua senha.

O adaptador usa `push: false`. Gerar e revisar a migração antes de aplicar. Executar somente na pasta experimental:

```powershell
npm.cmd run migrate:create
npm.cmd run migrate
npm.cmd run migrate:status
npm.cmd run smoke
npm.cmd run smoke
```

O smoke deve criar, ler, atualizar e excluir registro sintético, negar leitura sem autorização e encerrar a conexão. Repetir para detectar problemas de persistência e limpeza. Não executar comandos destrutivos de reset/fresh.

## Critérios para avançar

- Instalação estrita sem conflitos, lockfile auditado e zero vulnerabilidades conhecidas.
- Migração inicial revisada e aplicada em banco descartável, teste de CRUD repetível e acesso negado por padrão.
- Testar ainda a integração Next.js e o painel em ambiente protegido antes de instalar no site público.
- Preservar os testes, a segurança, o design e o conteúdo publicados. A identidade e o fluxo editorial serão implementados em fases próprias.

Nenhum teste de banco ou de compatibilidade executado nesta etapa pode ser presumido como aprovado antes de evidência real.
