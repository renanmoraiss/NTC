# CMS — provisionamento por convite (03B.2A)

Estado: implementação experimental, testes de banco pendentes. Sem integração ao painel ou deploy.

## Contrato inicial

O operador autorizado emite um convite para e-mail canônico e papel fixo de autor ou editor. A criação de novos administradores será tratada por fluxo explícito de elevação de privilégio. O token contém 32 bytes aleatórios de `node:crypto`, codificados em 64 caracteres hexadecimais minúsculos. O banco recebe e armazena somente SHA-256 dos bytes decodificados. Na aceitação, calcula o verificador internamente. Não usar o verificador como token. Não confundir este mecanismo com hashing de senhas humanas.

O prazo inicial é de 24 horas, contado pelo relógio do PostgreSQL. Um e-mail tem no máximo um convite não consumido e não revogado, inclusive quando expirado. Para reemitir, revogar o anterior e gerar novo token. O token consumido não pode ser reutilizado nem revogado. A conta é criada somente no consumo, com papel e e-mail definidos na emissão. O estado ativo não comprova login, propriedade do e-mail por si só ou MFA.

## Fronteira e concorrência

A emissão e a revogação exigem conta administrativa ativa e versão de segurança atual. O consumo revalida e bloqueia a conta emissora antes de bloquear o convite. Mudança de papel ou estado invalida os convites emitidos pela versão anterior, inclusive após reativação. A criação da conta e o registro do consumo são atômicos; falha ou rollback não consome o convite. A expiração é conferida depois de potenciais esperas na criação da conta.

A migration 002 é aditiva, de execução única e exige o esquema experimental vazio da 001. Não altera o painel, dados públicos ou os bancos anteriores. O dono do esquema ainda pode executar DML direto. O UUID e a versão fornecidos às funções são parâmetros internos, não credenciais de autenticação. Não expor essas funções ao navegador. A separação de roles de execução e proprietário, testes de privilégios e concorrência real, e integração com sessão autenticada e MFA serão entregas posteriores. Em produção, parametrizar comandos, evitar registro de valores sensíveis em logs e telemetria, implementar rate limiting e entrega de e-mail autorizada; não há envio de e-mail neste experimento.

## Validação

Na raiz do repositório, executar `npm run test:cms-identity`. Aplicar a migration 002 somente no banco local `ntc_cms_identity_poc` já migrado pela 001; executar `002_invitations_test.sql` com a mesma role. Os testes usam tokens sintéticos e rollback. Não reaplicar a 001 ou 002 depois de sucesso. O CI não executa PostgreSQL nesta revisão.

A homologação concorrente deverá cobrir consumo duplo, rollback do primeiro consumidor, revogação contra consumo, expiração após bloqueio e alteração de versão do emissor. A homologação local do site e o CI permanecem obrigatórios.
