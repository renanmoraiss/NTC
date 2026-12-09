# Engenharia — concorrência PostgreSQL automatizada (EA.4)

Estado: integrada no PR #77, CI pós-merge 48317072393 aprovado. Reutiliza o contêiner isolado da EA.2 e o esquema original vazio após a EA.3. Não altera migrations, funções SQL, imagem, dependências npm ou runtime.

## Transporte

O runner de concorrência mantém a interface local --local-poc com psql explícito e recusa CI, GitHub Actions e Vercel nesse modo. O novo modo --ci-poc aceita somente ID hexadecimal completo de contêiner e credencial sintética hexadecimal de 32 bytes, com CI, GitHub Actions, Linux hospedado e NTC_POSTGRES_CI=1. Essas verificações evitam uso acidental; não autenticam criptograficamente a origem.

O script de infraestrutura valida o contêiner que acabou de criar e transmite seu ID ao runner Node 24.23.0. Cada processo filho usa Docker pelo socket Unix local, docker exec -i com usuário de sistema postgres e o psql do contêiner. As conexões SQL usam apenas o proprietário experimental sem privilégios administrativos e 127.0.0.1:5432 interno. Não se conecta ao host, não publica portas e não monta o código no contêiner. Não herdar variáveis de configuração Docker, PG ou tokens do runner no transporte CI; só transmitir credencial do proprietário e parâmetros fixos de conexão. A senha administrativa não é passada ao Node.

Não alterar os limites de conexão, bloqueio, statement ou processo. Os cinco testes de transporte não acessam Docker nem PostgreSQL. O job de banco executa esses testes e a suíte real, sem npm ci adicional.

## Cenários e critérios

Reutilizar os 12 cenários existentes, com as mesmas fixtures e assertions: cinco de identidade (bootstrap duplo, suspensão/rebaixamento nas duas ordens, rollback do vencedor, e-mail duplicado) e sete de convites (duplo consumo, rollback, revogação vence, consumo vence, expiração durante espera, suspensão do emissor, emissão concorrente).

Cada disputa observa a primeira sessão idle in transaction e o bloqueio da segunda pela primeira via pg_stat_activity e pg_blocking_pids antes de liberar a primeira. Não usar sleep como substituto da barreira. A expiração depende do relógio do banco e exige que a barreira tenha sido observada antes do vencimento. Os SQLSTATE e mensagens esperados continuam obrigatórios.

Exigir saída zero do runner, exatamente 12 mensagens de bloqueio observado, resumo 12/12 e confirmação de limpeza. Por conexão independente, confirmar esquema ntc_identity vazio e ausência de namespace ntc_identity_test_. O trap da infraestrutura remove contêiner e volumes, inclusive em falha tratável. Se um docker exec for interrompido abruptamente, não presumir que todos os processos internos foram encerrados; o descarte do contêiner é a última fronteira de limpeza.

## Limites

O runner original aplica cópias das migrations 001/002 em um namespace aleatório, sem alterar o esquema original. A migration 003 e seus testes são executados separadamente na EA.3; as disputas não testam logins reais ou concorrência das futuras roles de capacidade. Os 12 cenários não equivalem a teste de carga massiva, MFA persistente ou ausência de todas as race conditions. Não substituir smoke tests HTTP e persistência do Payload por esta evidência.

A aprovação exige os quatro jobs completos e o CI pós-merge. Nenhum teste local adicional é necessário para os cenários equivalentes quando homologados remotamente.
