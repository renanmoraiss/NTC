# CMS Foundation — prova de conceito isolada

Estado: implementação experimental, sem integração ao frontend e sem autorização de deploy.

## Decisão técnica

Testar Payload 3.94.2, adaptador PostgreSQL da mesma versão, Next 16.4.6 e React/React DOM 19.3.1. Não adotar a linha 4 em beta. O manifesto upstream de Payload 3.94.2 exige Node 24.22.3 ou posterior da linha 24; manter npm 11. A faixa de GraphQL 16 atende ao peer declarado e está fixada no lockfile experimental.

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
npm.cmd audit --package-lock-only --audit-level=info
npm.cmd ci --engine-strict --strict-peer-deps --strict-allow-scripts --workspaces=false
npm.cmd install-scripts ls
npm.cmd ls --all
npm.cmd audit --audit-level=info
npm.cmd test
```

Interromper ao primeiro erro. Não usar force, legacy-peer-deps, relaxamento de engines ou exceções de auditoria. O lockfile experimental é versionado. Não copiar automaticamente para o workspace público. O manifesto nega os scripts de instalação do esbuild; a instalação deve usar `--strict-allow-scripts` e não apresentar scripts não revisados. Não conceder permissões adicionais sem revisão.

## Etapa B — PostgreSQL local descartável

Somente após aprovação da etapa A, criar um banco novo e exclusivo `ntc_cms_poc` e um usuário de mesmo nome, sem privilégios de superusuário, criação de roles ou outros bancos. Não reutilizar o banco de outro projeto. Restringir `listen_addresses` a `127.0.0.1` e confirmar a configuração após reiniciar a instância local. Usar PostgreSQL nativo local em 127.0.0.1:5432. Em `psql`, como administrador, executar separadamente:

```sql
CREATE ROLE ntc_cms_poc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
```

Definir a senha com o comando interativo `\password ntc_cms_poc`, sem incluí-la no histórico de comandos. Criar o banco:

```sql
CREATE DATABASE ntc_cms_poc OWNER ntc_cms_poc;
REVOKE ALL ON DATABASE ntc_cms_poc FROM PUBLIC;
```

Se o banco ou role já existir, não sobrescrever nem reutilizar sem revisar. Copiar `.env.example` para `.env` na pasta experimental e preencher `NTC_CMS_POC_DATABASE_URL` com a URL PostgreSQL do usuário e banco descartáveis, usando senha codificada para URL. Não enviar o arquivo ou sua senha.

O adaptador usa `push: false`. A migração inicial revisada deve ser copiada pelo preparador junto com o lockfile; não regenerá-la em cada instalação. Executar somente na pasta experimental:

```powershell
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

## Evidência local de 2026-12-03

Relatos de execução do mantenedor no Windows: Node 24.23.0, npm 11.21.3 e PostgreSQL 18.7. A resolução inicial apresentou sete avisos moderados derivados de dois avisos primários. Overrides restritos a Monaco/DOMPurify 3.4.18 e core-utils/esbuild 0.25.12, com regeneração do lockfile, resultaram em zero vulnerabilidades reportadas. A comparação registrou a retirada de 23 nós do esbuild 0.18.20 e a atualização do DOMPurify; nenhuma outra alteração de versão ou integridade foi reportada. A instalação estrita, a árvore instalada, a auditoria completa, 13 testes de configuração e a transformação TypeScript pelas duas versões instaladas do esbuild foram aprovadas localmente.

A migration 20261203_215050_foundation foi gerada, revisada e aplicada em banco vazio (batch 1). Dois testes CRUD, incluindo negação de leitura sem override de acesso, passaram. A consulta final confirmou nove tabelas, zero registros em foundation_probes, users e users_sessions, e uma migration registrada. O banco usa role sem privilégios administrativos globais, acesso local e revogação de PUBLIC no banco experimental.

O manifesto passou a negar explicitamente os scripts de instalação de esbuild. Uma segunda instalação limpa no Windows, com lockfile idêntico, `--engine-strict`, `--strict-peer-deps` e `--strict-allow-scripts`, instalou 277 pacotes, apresentou zero vulnerabilidades e nenhum script não revisado. Os 13 testes de configuração e a transformação TypeScript com esbuild 0.25.12 e 0.28.2 passaram. O histórico da migration foi reconhecido, nova execução de migrate não aplicou outra migration e dois smoke tests adicionais passaram no mesmo banco descartável. A configuração temporária foi removida ao final.

O mantenedor confirmou a igualdade SHA-256 dos quatro artefatos copiados e a equivalência do manifesto e da formatação Prettier dos três arquivos de migration. A limpeza posterior de espaços e tabulações no SQL gerado foi necessária para o `git diff --cached --check`. O commit `fdfbbfd` versionou o manifesto, lockfile e migrations. A inspeção remota confirmou as versões corrigidas, os campos de integridade das dependências e as nove tabelas do snapshot e da migration.

As verificações locais do site passaram: lint, formato, typecheck, 86 testes Vitest, 13 testes da PoC, 15 testes de auditoria, sete testes de segurança do workflow, verificações de conteúdo e segredos, auditoria e build. A primeira execução E2E teve 94/95 testes aprovados, com falha de navegação em Equipamentos. Sem mudanças no site ou nos timeouts, dez repetições isoladas e uma nova suíte completa (95/95) passaram sem retries. A causa da falha inicial não foi determinada; a evidência foi preservada localmente.

## CI e limitações

O job CMS foundation (Linux) prepara a PoC a partir dos artefatos versionados, instala com política estrita, audita as dependências, executa os testes de configuração e verifica a transformação TypeScript pelas duas versões de esbuild. A [EA.6B](engineering-payload-persistence.md) homologou migrations e smoke contra banco descartável no CI (PR #80). A validação histórica acima é local, fornecida pelo mantenedor. O resultado do job deve ser consultado no commit final, não presumido.

Permanecem avisos de dependências descontinuadas do Drizzle. A persistência entre processos foi homologada na EA.6B; os testes CRUD não constituem homologação da autenticação definitiva ou segurança de produção. A integração HTTP experimental do Next.js foi homologada separadamente na EA.6C. Não usar migrations destrutivas ou introduzir segredos, backups, `.env` ou `node_modules` no Git.

## Encerramento da fase 02A

O advisory [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) bloqueou a auditoria Linux com DOMPurify 3.4.18. A atualização pontual para 3.5.0 (`bdf8649`) alterou apenas esse pacote no lockfile e o override correspondente. A instalação estrita, auditoria e 13 testes locais passaram. Os três jobs do PR #60 e da main pós-merge (`67bdc85`) foram aprovados. A fase 02A está concluída no escopo da prova de conceito; a [fase 02B](cms-admin-poc.md) mantém o painel isolado até homologação.
