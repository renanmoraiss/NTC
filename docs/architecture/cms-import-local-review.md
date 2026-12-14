# Revisão local complementar da fase 05

A política EA.7 continua vigente. Este procedimento não substitui os seis jobs nem os sete artefatos obrigatórios, não modifica faturamento, proteção, workflow ou deploy. O bloqueio pós-merge da fase 04 permanece. Não integrar a branch.

## 1. Checkout e testes sem banco

Em uma cópia local limpa do repositório, use Node 24.23.0 (referência do CI) e npm 11. No PowerShell:

```powershell
git fetch origin
git switch feat/cms-migration-reconciliation
git pull --ff-only origin feat/cms-migration-reconciliation
node --version
npm.cmd --version
npm.cmd ci
node experiments/cms-migration/local-review.mjs
```

Caso a branch ainda não exista localmente, use git switch --track origin/feat/cms-migration-reconciliation. Não descarte alterações existentes. O roteiro exige checkout limpo antes e depois, roda as seis suítes de migração, quatro CLIs somente leitura e Prettier fixado para todo o projeto. Não oculta falhas, não altera arquivos rastreados e não executa instalação automaticamente. O relatório JSON fica em .local/cms-import-review, sem stdout de conteúdo ou credenciais, vinculado a SHA, plataforma, versão Node, resultados e duração. Evidência local não é atestação criptográfica. Não enviar logs com segredos, dados pessoais ou dumps.

Se Prettier falhar, registrar a saída e revisar as alterações de estilo na branch antes de atribuir aprovação a outro SHA. Não usar formatação para esconder falhas. Os demais checks da aplicação e as suítes do CI continuam exigidos.

## 2. Preparar a PoC isolada, sem conexão ao banco

Somente após examinar os resultados da etapa anterior:

```powershell
node experiments/cms-migration/prepare-import-proof.mjs
Set-Location .local/cms-import-proof
npm.cmd ci --engine-strict --strict-peer-deps --strict-allow-scripts --workspaces=false
npm.cmd install-scripts ls
npm.cmd audit --audit-level=info
```

A preparação recusa uma pasta existente. Preservar artefatos, não apagar diretórios automaticamente. As dependências são obtidas pelo lockfile existente; não instalar versões diferentes para contornar incompatibilidades. Nenhuma conexão PostgreSQL é necessária para a preparação.

## 3. Gerar migration candidata, não aplicar

Requer uma instância PostgreSQL exclusivamente descartável em loopback, banco novo e role sem privilégios elevados, ambos ntc_cms_import_poc. O banco deve pertencer à role e ter o comentário ntc-cms-import-disposable-v1. Não reutilizar banco institucional ou PoC anterior. Provisionamento é responsabilidade do operador autorizado. Não colocar senha no Git, chat, comandos históricos ou relatórios. Configurar NTC_CMS_IMPORT_DATABASE_URL privadamente no processo local, conforme o guard do arquivo import-proof.config.mjs; nunca reutilizar DATABASE_URL. Não desabilitar os guards.

Na pasta preparada, depois de provisionar e verificar o banco:

```powershell
$env:NTC_CMS_IMPORT_POC = '1'
$env:NODE_ENV = 'development'
$env:PAYLOAD_CONFIG_PATH = (Resolve-Path payload.config.mjs).Path
npm.cmd exec --offline -- payload migrate:create content_import
```

A sintaxe de geração segue a documentação nativa em https://payloadcms.com/docs/database/migrations; a execução na versão fixada ainda precisa ser comprovada. Não usar flags que aceitam prompts automaticamente. Não executar migrate, migrate:fresh, migrate:reset, migrate:refresh ou push. Parar após a geração e revisar SQL, snapshot, índice de migrations, constraints únicas, referências, tabelas de versões e segurança antes de qualquer aplicação. Registrar hashes dos arquivos produzidos sem enviá-los a produção. A migration inicial de banco vazio não constitui plano de atualização de uma base existente.

## 4. Aplicação e prova real: ainda bloqueadas

Após revisão explícita da migration e confirmação do ambiente descartável, será necessária uma aplicação controlada e execução de synthetic-import-proof.mjs. A prova exige banco recém-migrado sem fixtures, valida rollback, concorrência, versões e conflito. Não executar nesta etapa, não declarar homologação com evidências simuladas. A homologação integral permanece bloqueada por faturamento e exige cumprimento ou revisão formal da política, não mera execução deste roteiro.
