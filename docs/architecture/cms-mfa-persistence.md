# CMS — persistência e invariantes de MFA (03C.2A)

Estado: implementação experimental em homologação. Retomada após EA.7 (PR #82). Nenhum endpoint, sessão, integração com painel ou autorização de produção.

## Decisão

Fator TOTP identificado por UUID, vinculado à conta institucional. Um fator pendente ou ativo por conta; expirado ainda ocupa o slot até revogação. Inscrição de dez minutos, ativação exige versão de segurança da inscrição ainda atual. Revogação é terminal; novo fator requer novo UUID e nonce. Fator ativo permanece associado à conta após mudança de papel, mas cada operação exige conta ativa e versão atual. Suspensão bloqueia operação. Recuperação administrativa e invalidação de sessões após revogação pertencem às entregas seguintes; não há sessões reais nesta fase.

Segredo de 20 bytes cifrado com AES-256-GCM (node:crypto), chave externa de 32 bytes, nonce aleatório de 12 bytes e tag de 16 bytes. AAD canônica inclui domínio ntc:totp:v1, UUID da conta, UUID do fator e versão inteira da chave. Abertura exige autenticação do envelope, sem devolver bytes antes da validação da tag. Persistir somente envelope e versão, sem chave nem segredo Base32. Unicidade de nonce por versão é verificada no banco, inclusive em fatores revogados. Uma versão deve identificar uma chave distinta; gestão de chave, orçamento de uso de nonce, rotação e recuperação não estão implementados. Falha de unicidade requer nova cifragem, nunca reaproveitar nonce. Não prometer eliminação completa de memória em JavaScript. Não registrar chaves, segredos, códigos ou envelopes em logs.

## Transação e fronteira

Migration 004 exige banco experimental vazio e proprietário não privilegiado, após 003. Operações SECURITY INVOKER, sem grants de execução ou tabela para PUBLIC ou roles de convites. Proprietário é confiável e pode fazer DDL: triggers não são uma barreira contra ele. Todas as operações de fator adquirem lock de conta antes do fator. Aceitação revalida versão e estado, obtém clock_timestamp após locks e exige contador na janela anterior/atual/próximo, estritamente maior que last_accepted_timestep. Ativação já consome seu contador. Rollback desfaz avanço; commit concorrente impede replay. Contador bigint PostgreSQL assinado é suficiente para os períodos Unix atuais e futuros suportados pelo relógio Node. Janela futura pode bloquear contador atual; nunca reduzir contador.

accept_totp_step recebe um contador previamente verificado por chamador interno confiável; não verifica HMAC ou prova de identidade. Não expor a função ao cliente ou conceder a role de runtime. O futuro serviço deverá vincular verificação do envelope e TOTP ao desafio específico, revalidar conta e consumir desafio, contador e autorização na mesma transação, com rate limiting e auditoria. A cifra e SQL não estão ligados por serviço nesta etapa. A rejeição de replay de contador não substitui desafio de uso único. Mudança de fator exigirá invalidação de sessões e controle de recuperação antes de runtime.

## Evidência

Dez testes Node do envelope (formato, nonce, chave, contexto e adulteração). Migration e seis grupos SQL: unicidade, ativação, replay, expiração, suspensão, versão, revogação, ACL e rollback. Cinco cenários adicionais de concorrência em PostgreSQL real, com barreiras observadas por pg_blocking_pids: ativação dupla, consumo duplo, rollback, revogação e suspensão concorrentes. Preservar os 12 cenários anteriores. CI exige quatro migrations, 28 grupos SQL, 12 rejeições esperadas, 17 cenários e 17 bloqueios reais, estado vazio e cleanup. Relatório estruturado evolui com esses marcos; sete artefatos e seis jobs continuam obrigatórios. Os números são critérios esperados até homologação, não resultados já obtidos.

## Próximas entregas

03C.2B: desafios de inscrição e autenticação, integração transacional do verificador, desenho de privilégios, gestão de chaves e invalidação de credenciais; depois recuperação, abuso e sessões. Não implementar bootstrap público ou integrar a autenticação experimental do Payload como se fosse identidade definitiva.
