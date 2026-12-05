# CMS — persistência de identidade (03B.1)

Estado: implementação inicial em SQL, validação PostgreSQL pendente. Sem integração ao painel 02B e sem autorização de deploy.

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

Aplicação da migration, testes transacionais e confirmação de esquema vazio após rollback. Depois, executar teste concorrente real com conexões independentes, incluindo bootstrap duplo e duas tentativas de suspensão/rebaixamento dos últimos administradores; provar contador consistente e que a última conta permanece ativa. Os testes SQL desta entrega são sequenciais e não demonstram concorrência real. O CI atual não executa estes scripts contra PostgreSQL. A homologação local e os checks do site continuam obrigatórios.

Referência técnica: [isolamento de transações no PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html).
