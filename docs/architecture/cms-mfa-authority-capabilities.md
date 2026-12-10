# CMS — capacidades da autoridade MFA (03C.2B.3B.4C)

Estado: capacidades SQL experimentais e adaptadores Node separados. Sem KMS ou credenciais de produção.

## Fronteira

| Capacidade  | Operações                                                 |
| ----------- | --------------------------------------------------------- |
| Bloqueio    | fence                                                     |
| Recuperação | claim, lock_recovery, recovery_inventory, stage, activate |
| Uso         | reserve_use                                               |

A migration 002 cria três roles NOLOGIN, sem privilégios administrativos, concedendo somente CONNECT, USAGE e EXECUTE específicos. As funções de capacidade são SECURITY DEFINER com proprietário experimental, referências qualificadas e search_path fixo. Não há acesso direto às tabelas nem autorização para criar objetos temporários. PUBLIC continua sem acesso. A recuperação lê apenas versão e UUID por funções vinculadas à tentativa sob lock do singleton. Não há exportação de material.

O adaptador Node anterior é separado em três fábricas; o chamador de cada uma recebe somente os métodos de sua responsabilidade e uma conexão exclusiva apropriada. O coordenador usa apenas recuperação. O teste de integração usa três logins efêmeros com memberships individuais herdadas, sem SET ROLE para a capacidade; o proprietário fica reservado à preparação e verificação de estado. Esses logins não são configuração de produção.

## Evidências

Quatro grupos SQL verificam a matriz completa, atributos, memberships, ausência de grants indevidos, funções e preservação dos metadados. Três rejeições da migration por banco, role e repetição. Dezenove negações reais por conexões autenticadas verificam acesso direto, elevação, temporários e operações cruzadas. A suíte anterior de quatro integrações passa a usar as capacidades restritas, mantendo as duas disputas e o bloqueio observado. Um teste Node adicional verifica a superfície dos adaptadores.

## Limites

O proprietário e o administrador PostgreSQL continuam confiáveis. As capacidades não autenticam o operador externo nem comprovam confirmação do banco de identidade, custódia ou autorização de cifragem. O bloqueio de metadados não drena operações iniciadas no provedor. A etapa [03C.2B.3B.5A](cms-mfa-key-provider.md) integra um provedor criptográfico efêmero e reserva durável. Integração ao KMS real, separação física, política de retenção, recuperação de falhas e controle distribuído permanecem pendentes.
