# CMS — provisionamento por convite (03B.2A)

Estado: migration 002, 84 testes Node.js e testes SQL sequenciais aprovados localmente; 12 cenários concorrentes e homologação local aprovados; PR #65 incorporada com CI pós-merge aprovado. Sem integração ao painel ou deploy.

## Contrato inicial

O operador autorizado emite um convite para e-mail canônico e papel fixo de autor ou editor. A criação de novos administradores será tratada por fluxo explícito de elevação de privilégio. O token contém 32 bytes aleatórios de `node:crypto`, codificados em 64 caracteres hexadecimais minúsculos. Na emissão, o banco recebe e armazena somente SHA-256 dos bytes decodificados. Na aceitação, recebe o token e calcula o verificador internamente. Não usar o verificador como token. Não confundir este mecanismo com hashing de senhas humanas.

O prazo inicial é de 24 horas, contado pelo relógio do PostgreSQL. Um e-mail tem no máximo um convite não consumido e não revogado, inclusive quando expirado. Para reemitir, revogar o anterior e gerar novo token. O token consumido não pode ser reutilizado nem revogado. A conta é criada somente no consumo, com papel e e-mail definidos na emissão. O estado ativo não comprova login, propriedade do e-mail por si só ou MFA.

## Fronteira e concorrência

A emissão e a revogação exigem conta administrativa ativa e versão de segurança atual. O consumo revalida e bloqueia a conta emissora antes de bloquear o convite. Mudança de papel ou estado invalida os convites emitidos pela versão anterior, inclusive após reativação. A criação da conta e o registro do consumo são atômicos; falha ou rollback não consome o convite. A expiração é conferida depois de potenciais esperas na criação da conta.

A migration 002 é aditiva, de execução única e exige o esquema experimental vazio da 001. Não altera o painel, dados públicos ou os bancos anteriores. O dono do esquema ainda pode executar DML direto. O UUID e a versão fornecidos às funções são parâmetros internos, não credenciais de autenticação. Não expor essas funções ao navegador. A separação de roles de execução e proprietário, testes de privilégios e concorrência real, e integração com sessão autenticada e MFA serão entregas posteriores. Em produção, parametrizar comandos, evitar registro de valores sensíveis em logs e telemetria, implementar rate limiting e entrega de e-mail autorizada; não há envio de e-mail neste experimento.

## Validação

Na raiz do repositório, executar `npm run test:cms-identity`. Aplicar a migration 002 somente no banco local `ntc_cms_identity_poc` já migrado pela 001; executar `002_invitations_test.sql` com a mesma role. Os testes usam tokens sintéticos e rollback. Não reaplicar a 001 ou 002 depois de sucesso. O CI não executa PostgreSQL nesta revisão.

O runner `concurrency.mjs` agora reproduz as migrations 001 e 002 em esquema temporário exclusivo. Além dos cinco cenários de identidade, valida consumo duplo, rollback do primeiro consumidor, revogação e consumo em ambas as ordens, expiração durante bloqueio no contador, suspensão do emissor e emissão duplicada por administradores distintos. Verifica bloqueio efetivo, SQLSTATE, estado e vínculo da identidade, e preserva o esquema original vazio. A expiração usa fixture sintética de dez segundos e exige que o bloqueio seja observado antes do prazo; não altera a regra de 24 horas.

Executar com a mesma role `ntc_cms_identity_poc`, usando o procedimento de credencial em memória descrito em [persistência de identidade](cms-identity-persistence.md). Não reaplicar migrations. Os 12 cenários e 325 testes de regressão foram aprovados localmente. CI pós-merge 47676714418 aprovado. A separação de privilégios prossegue na [entrega 03B.2C](cms-database-privileges.md).
