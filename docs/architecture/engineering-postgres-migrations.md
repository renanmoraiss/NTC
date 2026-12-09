# Engenharia — migrations PostgreSQL automatizadas (EA.3)

Estado: integrada no PR #76, CI pós-merge 48280854879 aprovado. Estende o job PostgreSQL infrastructure (Linux) da EA.2, sem alterar os arquivos SQL existentes, o runner local, a imagem fixada, dependências ou runtime.

## Execução

A infraestrutura descartável gera credenciais separadas e valida a conexão, rede e ACLs antes de executar SQL. Os seis arquivos originais de experiments/cms-identity/sql são transmitidos ao psql por stdin via docker exec, sem bind mount e sem conexões ao host. Cada comando usa processo e conexão separados com ON_ERROR_STOP, sem ler psqlrc e sem prompt de senha. O script preserva o cleanup da EA.2. Não passar arquivos arbitrários ou credenciais pelo workflow.

| Migration | Role                 | Teste SQL | Grupos de evidências |
| --------- | -------------------- | --------- | -------------------- |
| 001       | ntc_cms_identity_poc | 001       | 9                    |
| 002       | ntc_cms_identity_poc | 002       | 7                    |
| 003       | postgres             | 003       | 6                    |

A migration 003 também emite uma evidência de validação de ACLs, separada dos 22 grupos dos testes SQL. Exigir código de saída zero e quantidade esperada de notices em cada arquivo; não tratar notices isolados como prova de sucesso. Os stdout dos testes são descartados (podem conter identificadores sintéticos). Diagnósticos de erro referem-se somente aos dados sintéticos, com credenciais mascaradas.

## Testes negativos e integridade

Antes de cada migration, executar o mesmo arquivo com banco incorreto e role incorreta, em duas chamadas independentes; exigir saída 3 do psql e SQLSTATE P0001 do guard. Não confundir erro de autenticação ou conexão com rejeição do SQL.

Após cada aplicação, tentar reaplicar a migration e exigir SQLSTATE específico: 42P06 (duplicate_schema), 42P07 (duplicate_table), 42710 (duplicate_object). O código SQL usa transações; qualquer falha não deve deixar alterações parciais. Os testes originais rodam depois da tentativa de reaplicação.

Após cada teste SQL, uma conexão nova verifica singleton de controle único e não inicializado, zero administradores ativos, nenhuma conta e, após 002/003, nenhum convite. Depois de 003, verificar novamente as flags NOLOGIN e ausência de memberships das duas roles de capacidade e a matriz EXECUTE das três funções externas.

## Limites

Os 22 grupos de notices representam grupos de verificações SQL, não 22 casos unitários independentes. Nove rejeições esperadas e três verificações de estado são evidências adicionais; não somar indiscriminadamente às suítes Node/Playwright.

O teste 003 simula as roles por SET LOCAL SESSION AUTHORIZATION em uma conexão autenticada como postgres, não é login real das futuras roles de runtime. As migrations permanecem de execução única, não são idempotentes, e este teste não valida atualização de um banco com dados reais. Os testes não comprovam todas as possibilidades de rollback, ataques, isolamento em outros sistemas operacionais ou concorrência. A [EA.4](engineering-postgres-concurrency.md) incorpora o runner de concorrência em ambiente descartável. Os testes HTTP e a persistência do Payload permanecem pendentes.

Os quatro jobs precisam passar para aprovar o PR. A substituição de repetição local vale somente para os cenários efetivamente cobertos; não executar novamente as migrations nos bancos do mantenedor. A imagem continua restrita ao CI, não aprovada para produção.
