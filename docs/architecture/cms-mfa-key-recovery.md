# CMS — recuperação e retenção de chaves MFA (03C.2B.3B.3A)

Estado: experimento SQL, sem material criptográfico, infraestrutura de backup ou autorização de produção.

## Barreira local

A migration 009 adiciona estado bloqueado, epoch local e piso externo confirmado ao controle singleton. Iniciar recuperação bloqueia novas reservas, publicação de envelopes e rotação normal, inclusive operações concorrentes. O registro de versões anteriores permanece intacto; o verificador não é alterado. A conclusão exige epoch atual, piso não inferior ao maior número local e identificador de chave ainda não registrado localmente. A nova versão é piso mais um. A chave ativa anterior torna-se decrypt_only e o evento de recuperação é concluído na mesma transação que reabre o registro.

O piso e a identidade da chave são afirmações do operador confiável, não provas criptográficas. Um banco restaurado pode perder epochs, reservas, versões ou eventos; a barreira local não detecta restauração, nem impede um proprietário comprometido de alterar o schema ou usar primitivas legadas. Não retomar tráfego apenas porque o banco declara estado desbloqueado.

## Procedimento externo obrigatório (ainda não implementado)

1. Isolar instâncias antigas e bloquear operações de cifragem no provedor independente antes de restaurar. Drenar operações em trânsito e impedir split brain.
2. Restaurar em ambiente isolado. Iniciar a barreira local e confirmar COMMIT durável. Não reabrir acesso a aplicações.
3. Reconciliar inventário externo de todas as versões já utilizadas, inclusive as ausentes do backup, e preservar vínculos antigos para leitura. Obter piso máximo comprovado e provisionar material novo e exclusivo, com identidade imutável. Na ausência de evidência confiável, permanecer bloqueado.
4. Concluir a recuperação com epoch, piso e identidade confirmados. Confirmar COMMIT e verificar estado antes de qualquer reabertura. Resultado incerto exige reconciliação, nunca retry cego.
5. Liberar somente a nova identidade para cifragem no provedor, manter anteriores apenas para leitura conforme política de segurança e revalidar identidade, sessões e fatores afetados pela restauração. Não reutilizar a chave antiga, mesmo se o contador local parecer baixo.

A verificação de fatores antigos requer material e contexto corretos, e pode ser bloqueada por decisão de incidente. Não há recriptografia, destruição, revogação emergencial de provedor ou reconciliação externa automática nesta etapa.

## Retenção

O inventário local conta referências de fatores de qualquer estado e todas as reservas, inclusive abandonadas. É uma fotografia local, não uma autorização de exclusão. Mesmo zero referências não comprova ausência em backups, réplicas, arquivos ou operações pendentes. Não existe operação de destruição; preservar material conforme política externa até concluir análise de dependências, janela de retenção e autorização formal. Versões ausentes do backup precisam ser reconciliadas fora do banco.

## Evidências

Seis grupos SQL adicionais verificam bloqueio, validação de epoch e piso, avanço de versão, preservação de histórico, inventário conservador, ACL e rollback. Duas disputas com bloqueio observado verificam recuperação contra publicação e duas conclusões concorrentes. Manter nove migrations, 59 grupos SQL, 27 rejeições, 27 cenários e bloqueios reais, nove verificações integradas, seis jobs e sete artefatos.

A etapa [03C.2B.3B.3B](cms-mfa-key-reconciliation.md) ensaia reconciliação com autoridade externa efêmera e snapshot lógico regressivo. A política de retenção, restauração física e isolamento de produção continuam pendentes.
