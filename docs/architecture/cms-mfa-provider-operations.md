# CMS — limites operacionais do provedor MFA (03C.2B.3B.5C)

Estado: controle local experimental, sem transporte remoto ou KMS de produção.

## Admissão e deadlines

createManagedMfaOperations envolve o sealer autorizado e a decifragem. Há limites separados de quatro cifras e oito decifragens simultâneas por instância, configuráveis de 1 a 64. Não existe fila. Saturação recusa novas chamadas antes de reservar orçamento ou copiar segredo. A cifra tem deadline padrão de cinco segundos incluindo a reserva externa; a decifragem tem dois segundos, abaixo do idle_in_transaction_session_timeout de dez segundos do verificador. Ambos são configuráveis de 1 a 5000 ms por configuração confiável.

O relógio monotônico revalida a duração antes de reservar, depois da reserva, antes da cifra e ao entregar o resultado. A expiração rejeita o chamador e solicita cancelamento por AbortSignal. Se a reserva concluir tarde, não se inicia cifra. Não há retry nem devolução do orçamento. Uma resposta tardia de decifragem é limpa e descartada; uma resposta tardia de cifra não é entregue. A vaga permanece ocupada até a promise subjacente terminar, inclusive em falha ou timeout. O chamador não recebe diagnósticos internos. A cópia do segredo de cifra permanece até o encerramento efetivo da chamada, para não modificar dados que ainda estejam sendo lidos pelo transporte.

## Encerramento

control.stop é terminal e idempotente: recusa novas cifras e leituras e solicita cancelamento das operações admitidas. control.status retorna somente estado de admissão e contagens em andamento. Não reabrir a mesma instância. O operador deve parar todas as instâncias, aguardar contagens zeradas e confirmar término efetivo no provedor antes de prosseguir com a barreira de recuperação. O ensaio local para a instância anterior antes de fence e cria outra após reconciliação confirmada. Isso não substitui fence do provedor ou da autoridade SQL.

## Evidências

Doze novos testes Node verificam configuração, operação normal, saturação isolada, reserva tardia, falha tardia de cifra, descarte da decifragem tardia, stop terminal, buffer inválido e deadline monotônico mesmo com timer atrasado. Os 15 testes anteriores do provedor são preservados. O ensaio PostgreSQL usa a nova fronteira e retarda artificialmente a entrega de uma decifragem real; exige timeout, vaga ocupada, desafio não consumido, descarte do segredo após conclusão e posterior consumo único concorrente. O journal e o gate exigem a evidência adicional.

## Limites

AbortSignal é cooperativo. O adaptador remoto precisa limitar o transporte, não repetir operações e somente concluir sua promise quando não estiver mais usando os buffers locais; deve comprovar separadamente o destino de operações remotas indeterminadas. A contagem local não comprova cancelamento remoto, não evita split brain e não é rate limiting por usuário. Se o transporte nunca concluir, a vaga não volta e a cópia de cifra pode ficar retida até isolamento seguro do processo. Código síncrono que bloqueia o event loop não pode ser interrompido pelo timer; a resposta fora do prazo é recusada quando o controle retornar. O gate não limita tempo de aquisição de conexão ou comandos SQL, nem provisionamento de chaves; isso permanece separado. Nenhum segredo real ou credencial externa é usado. Custódia durável, retenção, backup, autorização remota e implantação seguem pendentes.
