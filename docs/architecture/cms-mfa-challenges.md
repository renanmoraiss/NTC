# CMS — desafios MFA (03C.2B.1)

Estado: experimento de persistência e consumo transacional após PR #83, sem autorização de runtime.

## Contrato

Cada desafio vincula UUID, conta, fator, versão de segurança, propósito (inscrição ou autenticação), verificador de 32 bytes e expiração de cinco minutos. O segredo do token não é persistido. O futuro serviço deverá gerar um token aleatório de 256 bits, calcular verificador com domínio separado e exigir prova da etapa anterior ao MFA; o SQL não implementa essa prova. Um desafio de inscrição não prolonga a validade do fator. Desafios simultâneos são permitidos nesta fase; limites de emissão, tentativas e retenção precisam ser definidos antes de produção.

A migration 005 exige banco experimental vazio e proprietário confiável. Locks na ordem conta, fator e desafio. A função de consumo confere todos os vínculos e expiração, chama a aceitação monotônica do contador da migration 004 e grava consumo na mesma transação. Qualquer falha desfaz ambos. Revogação, versão de segurança obsoleta, suspensão, expiração e replay impedem consumo. O sucesso não cria sessão. Funções SECURITY INVOKER sem grants a PUBLIC ou roles de convites. O proprietário pode modificar DDL e não é uma fronteira de segurança.

## Homologação

Seis grupos SQL e três cenários concorrentes adicionais com bloqueios reais: desafio duplicado, rollback e dois desafios sobre o mesmo fator e contador. Critérios de CI: cinco migrations, 34 grupos SQL, 15 rejeições esperadas de migrations, 20 cenários concorrentes e 20 bloqueios, estado original vazio e cleanup. Preservar os seis jobs e sete artefatos; números são critérios até execução confirmada.

## Limites e próxima entrega

03C.2B.2: geração e verificação de token, chave externa, abertura autenticada do envelope, verificação HMAC/TOTP dentro da fronteira transacional e testes de integração. O contador fornecido ao SQL ainda pressupõe verificador confiável; não expor funções nem conceder privilégios ao runtime. Ainda faltam rate limiting, proteção contra abuso, rotação e recuperação de chaves, invalidação de credenciais, retenção de desafios e sessões. Não há endpoints ou integração com Payload nesta entrega.
