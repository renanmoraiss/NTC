# CMS — fronteira de provedor criptográfico MFA (03C.2B.3B.5A)

Estado: contrato independente de fornecedor e referência local experimental. Não é KMS de produção, HSM ou armazenamento durável de material.

## Contrato

O provisionamento cria material AES-256 exclusivo e devolve apenas UUID opaco ligado à versão. As capacidades de provisionamento, controle e criptografia são objetos distintos. A implementação em memória não exporta material por sua API; a memória do processo continua confiável. Não usar para dados reais.

A recuperação exige isolamento externo e bloqueio da criptografia antes de bloquear a autoridade SQL. Depois de reconcileMfaKeys retornar sucesso confirmado, o operador confiável pode ativar exatamente a versão e UUID reconciliados no provedor. Nunca ativar a partir de resposta SQL incerta. Uma geração local invalidada não pode ativar candidatos antigos. Uma versão ativada não pode voltar a cifrar após bloqueio. A leitura histórica permanece disponível para versões anteriormente ativadas.

O adaptador de cifra valida contexto, reserva orçamento pela capacidade de uso e aguarda confirmação durável antes de chamar o provedor exatamente uma vez. Valida a identidade e o formato do envelope devolvido, limpa sua cópia do segredo e não repete resultados incertos. O ordinal não é nonce nem prova remota de autorização. O provedor de referência recusa ordinais repetidos ou inferiores ao maior aceito; reservas fora de ordem podem ser desperdiçadas deliberadamente. O envelope conserva o formato AES-GCM e AAD existentes.

## Evidências

Quinze testes Node cobrem falhas, reserva, ordenação, cópias, identidade, autenticação do envelope, rotação e bloqueio. A suíte PostgreSQL integra a referência às três capacidades restritas e ao coordenador: cifra com reserva confirmada, bloqueio com leitura histórica, nova versão reconciliada com leitura da anterior. Os três casos usam material efêmero e dois bancos reais no mesmo contêiner. Nenhuma conta ou segredo institucional é usado. O teste não altera o runtime público nem a integração de inscrição e verificação existente.

## Limites e próximos passos

A autorização depende de chamadores confiáveis: o ordinal sozinho não comprova reserva para um provedor remoto. Não entregar a interface crypto.seal a HTTP ou a código não confiável. A ativação local recebe o resultado confirmado do coordenador e não verifica o banco por si só. O estado do provedor e os segredos desaparecem com o processo; não há restauração, destruição segura, fencing distribuído, auditoria de produção ou credencial real. A referência não drena chamadas remotas em voo. As versões históricas sintéticas do ensaio SQL anterior não possuem material no provedor; o ensaio de leitura cobre somente as versões novas geradas por ele.

A escolha do KMS real precisa considerar compatibilidade de envelope, custódia durável, autorização atômica ou mecanismo equivalente, política de retry, identidades imutáveis, retenção e recuperação. Se o serviço exigir envelope diferente, migrar explicitamente o formato sem reutilizar material. Integrar inscrição e verificação por contrato de identidade criptográfica, sem devolver chaves brutas. Não substituir o KMS por armazenamento local em produção.

A [etapa 03C.2B.3B.5B](cms-mfa-provider-services.md) integra inscrição e verificação ao contrato do provedor, ainda sem credenciais ou material durável de produção.
