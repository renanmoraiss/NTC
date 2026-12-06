# CMS — persistência de identidade (03B.1)

Estado: migration 001 e testes sequenciais aprovados localmente no PostgreSQL 18.7 (06/12/2026); cinco cenários concorrentes aprovados em 06/12/2026; PR #64 incorporada, CI pós-merge aprovado. Sem integração ao painel 02B e sem autorização de deploy.

## Decisão

Usar banco experimental exclusivo `ntc_cms_identity_poc` e role homônima sem privilégios administrativos. A migration 001 não altera o banco do Payload, não cria credenciais, não instala pacotes e não migra usuários existentes. Ela é transacional, de execução única; repetir a aplicação falha sem sobrescrever o esquema. Os testes são sintéticos e fazem rollback.

A identidade possui UUID, e-mail canônico único, papel, estado, versão de segurança e timestamps. A política inicial aceita e-mails ASCII minúsculos de formato simples; não é um validador completo de endereços RFC. Identidade e e-mail não podem ser alterados nesta etapa. Ativo significa elegível para autenticação futura, não autenticado ou com MFA satisfeito.

A primeira identidade deve ser um administrador ativo. O bootstrap local serializa a inicialização pelo singleton de controle. Alterações de contas atualizam atomicamente o contador de administradores ativos; o predicado do UPDATE impede reduzir o total a zero. Em READ COMMITTED, PostgreSQL reavalia o predicado após uma atualização concorrente; em níveis de isolamento mais fortes, conflitos podem exigir abortar e repetir a transação completa. A versão de segurança cresce quando papel ou estado muda, mas não revoga sessões nesta etapa. Exclusão e TRUNCATE de contas são bloqueados pelo trigger.

O dono experimental do esquema ainda pode modificar ou desabilitar os controles e inserir fixtures diretamente. Isso não é uma fronteira de autorização contra o proprietário do banco. Nenhum runtime recebe acesso ao esquema. A separação de proprietário de migrations e role de execução, autorização de comandos, convite de uso único, revalidação do ator e auditoria transacional são entregas seguintes. Não expor a função de bootstrap por HTTP.

## Execução local

Criar a role e o banco separadamente como administrador PostgreSQL, sem reutilizar credenciais ou banco das fases anteriores:

```sql
CREATE ROLE ntc_cms_identity_poc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
```

Definir a senha pelo comando interativo `\password ntc_cms_identity_poc` no psql; não registrar a senha.

```sql
CREATE DATABASE ntc_cms_identity_poc OWNER ntc_cms_identity_poc;
REVOKE ALL ON DATABASE ntc_cms_identity_poc FROM PUBLIC;
```

Na raiz do repositório, usando o psql 18 local:

```powershell
$psql = 'C:\Program Files\PostgreSQL\18-dev\bin\psql.exe'
& $psql -X -W -h 127.0.0.1 -p 5432 -U ntc_cms_identity_poc -d ntc_cms_identity_poc -f experiments/cms-identity/sql/001_identity.sql
& $psql -X -W -h 127.0.0.1 -p 5432 -U ntc_cms_identity_poc -d ntc_cms_identity_poc -f experiments/cms-identity/sql/001_identity_test.sql
```

Interromper se a migration falhar. Não aplicar em outro banco e não apagar um banco existente para repetir o procedimento.

## Evidência necessária

A migration 001 e os testes sequenciais foram executados com sucesso pelo mantenedor. O rollback preservou o esquema vazio. O runner de concorrência usa conexões psql independentes, confirma bloqueio real em pg_blocking_pids antes de liberar a primeira transação e verifica SQLSTATE, estado das contas, versões e contador. Não usa apenas atrasos para presumir concorrência.

O runner cria um esquema de nome aleatório no mesmo banco experimental, reproduzindo a migration com apenas a substituição do namespace. O esquema original precisa estar vazio e permanece intacto. Há commits reais no esquema temporário, removido no final apenas se criado com sucesso pelo runner. Interrupção abrupta pode deixar um esquema de teste; não remover automaticamente esquemas de outras execuções. Não executar simultaneamente com outra atividade no banco experimental.

Cenários: bootstrap duplo; suspensão e rebaixamento concorrentes em ambas as ordens; rollback do primeiro escritor; unicidade de e-mail concorrente. O teste usa READ COMMITTED, não comprova todos os níveis de isolamento ou segurança do runtime.

Executar na raiz do repositório com a senha da role `ntc_cms_identity_poc` em memória, nunca na linha de comando ou no Git:

```powershell
if (Test-Path Env:PGPASSWORD) { throw 'PGPASSWORD ja definido; use outro terminal.' }
$credential = Read-Host 'Senha ntc_cms_identity_poc' -AsSecureString
try {
    $env:PGPASSWORD = [System.Net.NetworkCredential]::new('', $credential).Password
    node experiments/cms-identity/concurrency.mjs --local-poc 'C:\Program Files\PostgreSQL\18-dev\bin\psql.exe'
    if ($LASTEXITCODE -ne 0) { throw 'Concorrencia reprovada.' }
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    $credential.Dispose()
}
```

O CI atual não executa estes scripts contra PostgreSQL. Os cinco cenários concorrentes e a homologação local do site foram aprovados; CI pós-merge 47620943532 aprovado. A evidência de concorrência cobre somente os cenários executados.

Referência técnica: [isolamento de transações no PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html).
