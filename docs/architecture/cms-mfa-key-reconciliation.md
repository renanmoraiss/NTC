# CMS — reconciliação externa MFA (03C.2B.3B.3B)

Estado: experimento Node e PostgreSQL, sem KMS real, credenciais ou backup físico.

A autoridade simulada mantém memória independente do banco, histórico de versões e material efêmero gerado internamente. Não exporta chaves brutas; versões anteriores permanecem disponíveis para leitura autenticada. Somente a versão ativa pode cifrar, com orçamento independente de 1.048.576 usos. Uma barreira explícita bloqueia cifragem e invalida a tentativa anterior. Versões candidatas abandonadas não são reutilizadas.

## Protocolo

O operador confiável deve isolar todas as instâncias e acionar a barreira externa antes de qualquer restauração. A reconciliação reclama uma tentativa exclusiva na autoridade, confirma o início de recuperação SQL e lê o inventário local. A autoridade valida identidades conhecidas, recusa inconsistências e reserva material novo acima do maior número externo, inclusive candidatos abandonados.

A segunda transação conclui a recuperação SQL e confirma COMMIT. Uma terceira transação verifica epoch, piso, evento concluído, identidade ativa e orçamento inicial. Somente após sua confirmação a autoridade libera cifragem com a nova versão. Resultado incerto mantém o provedor bloqueado; não há retry automático, nem reabertura baseada apenas no estado do banco. A tentativa fica pendente para investigação. Operações administrativas e isolamento do banco são responsabilidades do operador confiável.

## Evidências

Dez testes Node cobrem snapshot anterior, leitura de envelopes antigos, perda de confirmação, command tag ROLLBACK, release, ausência de evidência, inventário inválido e invalidação de tentativa. Três verificações integradas criam um segundo schema descartável, simulam uma versão externa ausente no estado SQL, recuperam com versão superior e validam leitura antiga e nova inscrição real. Não é restauração de backup físico ou evidência de failover distribuído.

Preservar nove migrations, 59 grupos SQL, 27 rejeições, 27 cenários e bloqueios reais, nove verificações integradas anteriores, seis jobs e sete artefatos. As três novas verificações não são disputas concorrentes.

## Limites e retenção

A autoridade é um modelo em memória dentro do processo de testes. Reiniciar o processo perde seu histórico; não representa armazenamento durável, serviço independente autenticado, KMS ou coordenação distribuída. Não é garantia de detecção automática de restauração. A ativação recebe evidência do coordenador confiável; não é prova criptográfica de commit. A operação fence exige isolamento e drenagem externos em implementação real.

Não há destruição de material, decisão automática de retenção, integração ao verificador existente ou revalidação de sessões e fatores após desastre. O inventário SQL não prova ausência de dependências em backups. A etapa [03C.2B.3B.4A](cms-mfa-authority-persistence.md) introduz o registro durável de metadados em banco e role separados. Antes de produção, exigir autoridade em infraestrutura independente, integração ao coordenador, identidade imutável de material, limites do provedor, política formal de retenção, recuperação operacional real e controle de split brain.
