# CMS — adaptador durável da autoridade MFA (03C.2B.3B.4B)

Estado: integração experimental de metadados. Sem KMS, chaves brutas ou credenciais de produção.

O coordenador aceita métodos assíncronos de claim, stage e activate, preservando o simulador anterior. O adaptador recebe conexão exclusiva ao banco da autoridade e uma função confiável de provisionamento de identidade opaca.

## Transações e falhas

Cada operação confirma COMMIT real, usa synchronous_commit on e limites de espera, e descarta conexões com resultado incerto. O estágio valida o inventário de identidade contra o histórico externo sob bloqueio do singleton, confirma a leitura, solicita uma nova identidade ao provedor e, em outra transação, revalida tentativa, histórico e piso antes de gravar a versão. O provisionamento não ocorre sob lock SQL; concorrentes podem criar material órfão, que deve permanecer desabilitado e ser reconciliado pelo provedor. Nunca reutilizar material ou repetir automaticamente um provisionamento de resultado incerto.

A versão só é alocada quando stage confirma COMMIT. Uma identidade provisionada antes de falha do stage não pode cifrar, mesmo que ainda não conste do registro. Activate exige tentativa, versão e UUID exatos. ReserveUse retorna ordinal apenas após confirmação; não cifra. A confirmação perdida de activate pode deixar o metadado ativo sem sucesso retornado ao chamador. Isso exige bloqueio externo e investigação; não é garantia de estado bloqueado no banco. O adaptador não reabre o provedor nem executa cifra e não deve ser exposto a HTTP.

## Evidências

Dezesseis testes Node verificam inventário, ordem de provisionamento, confirmação de commits, rollback, falha de conexão, tentativa obsoleta e reserva. O CI cria um schema de identidade descartável em banco separado do registro persistido, testa uma tentativa exclusiva com bloqueio observado, descarta uma versão já alocada, reconcilia os dois bancos, disputa duas reservas reais e bloqueia novo uso. Quatro verificações integradas, duas disputas reais e um bloqueio explicitamente observado, além da baseline anterior. O provisionador do CI retorna UUID sintético, sem material de chave; não representa KMS nem autorização real de cifragem.

## Limites

A etapa [03C.2B.3B.4C](cms-mfa-authority-capabilities.md) separa os adaptadores e valida três logins experimentais restritos. Não há credencial de produção, custódia de material, autorização de cifragem no provedor, proteção contra split brain distribuído ou independência física de infraestrutura. O inventário completo é lido em cada estágio; dimensionamento e retenção devem ser tratados antes de produção. A próxima etapa deve integrar o provedor com material novo, autorização de uso e reconciliação de falhas.
