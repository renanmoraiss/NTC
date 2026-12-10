# CMS — reserva e publicação MFA (03C.2B.3B.2A)

Estado: experimento SQL, sem serviço Node de inscrição, endpoint, credenciais ou grants de runtime.

A migration 008 registra a reserva vinculada à conta, versão de segurança, fator, versão criptográfica e ordinal único. A reserva e a publicação são funções separadas, acessíveis somente ao proprietário experimental.

## Protocolo futuro do serviço

1. Reservar em transação independente READ COMMITTED, com synchronous_commit on e confirmação de COMMIT antes de cifrar.
2. Resolver material pelo identificador imutável e versão retornados. Cifrar uma única vez, sem manter locks durante a operação do provedor.
3. Publicar em outra transação. O banco revalida a chave ativa, a conta e a reserva; insere o fator e marca a reserva publicada atomicamente.
4. Retornar sucesso somente após confirmação de COMMIT. Em caso de falha posterior à reserva, não devolver orçamento nem repetir a tentativa automaticamente.

Rotação e publicação serializam no mesmo controle singleton, com ordem de locks registro, conta, reserva e fator. Uma reserva anterior à rotação não autoriza publicação na versão obsoleta. O histórico de reservas é imutável após publicação e não pode ser excluído ou truncado.

## Limites

O proprietário experimental pode chamar primitivas legadas, inclusive enroll_totp, para os testes anteriores. As novas funções não são uma fronteira contra comprometimento do proprietário. Não conceder acesso direto a tabelas ou primitivas legadas ao futuro runtime.

O SQL não prova cifragem, confirmação de commit da reserva ou uso único do material pelo chamador. Essas garantias dependem do serviço confiável futuro. Uma publicação revertida deixa a reserva não publicada; a fixture exercita atomicidade, não uma política de retry. A cifra, o verificador, o KMS e a recuperação de backup não foram modificados. Não utilizar em produção.

## Homologação

Seis grupos SQL adicionais e duas disputas concorrentes: rotação vence publicação obsoleta e publicação duplicada da mesma reserva. Preservar os 23 cenários e seis verificações criptográficas anteriores. Critérios: oito migrations, 53 grupos SQL, 24 rejeições, 25 cenários e bloqueios reais, seis jobs e sete artefatos.

A etapa [03C.2B.3B.2B](cms-mfa-enrollment-service.md) integra o serviço Node e o adaptador experimental de cifragem. Recuperação, retenção e provedor real permanecem pendentes.
