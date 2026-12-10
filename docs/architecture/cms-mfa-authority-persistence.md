# CMS — persistência da autoridade MFA (03C.2B.3B.4A)

Estado: fundação SQL experimental de metadados. Não contém chaves, segredos TOTP, credenciais de KMS ou endpoint.

## Fronteiras

A autoridade utiliza o banco ntc_cms_authority_poc e uma role proprietária distinta da identidade. O CI usa credenciais efêmeras independentes e revoga CONNECT de PUBLIC. Testa as duas direções de acesso por conexões reais. Os dois bancos compartilham o contêiner descartável de teste; isso não representa independência de infraestrutura, disponibilidade ou backup.

O histórico guarda versão, UUID opaco da chave, orçamento reservado e timestamps. O controle singleton guarda o maior número alocado, versão ativa e tentativa exclusiva. Operações serializam no controle, e os estados não autorizam uso de versões candidatas, abandonadas ou anteriores. Fence invalida tentativa anterior e bloqueia novas reservas. Stage aloca uma versão superior, activate exige vínculo exato da tentativa, versão e identidade. Reserve incrementa apenas a versão ativa até o limite de 1.048.576 usos.

## Contratos e limites

Toda chamada mutadora deve ocorrer em transação própria com synchronous_commit on e confirmação real de COMMIT antes de qualquer efeito externo. O SQL não pode comprovar material exclusivo, conclusão de recuperação no banco de identidade ou execução de cifragem. A ativação depende de coordenador confiável, isolamento do provedor, confirmação e reconciliação de commits. O proprietário experimental permanece confiável e não constitui uma role de runtime.

A migration não substitui ainda a autoridade em memória do PR 91. O adaptador Node e o KMS virão em entregas próprias. O próximo passo é conectar a autoridade durável ao protocolo existente, validar o inventário e proteger as capacidades administrativas e operacionais separadamente. Não conceder acesso proprietário a aplicações.

Não restaurar a autoridade junto com o banco de identidade. Em produção, exigir infraestrutura e domínio de falha independentes, backups próprios, controle externo de regressão e estratégia de recuperação do registro. A barreira não interrompe cifragens já iniciadas nem garante isolamento distribuído.

## Homologação

Uma migration de autoridade, três rejeições esperadas e seis grupos SQL verificam tentativa exclusiva, vínculo, bloqueio, abandono, orçamento, rollback, histórico e ACL. Após reinicialização ordenada do servidor, nova conexão verifica a persistência do histórico e incrementa o orçamento. Não é ensaio de perda abrupta de energia, recuperação de desastre ou teste de concorrência distribuída.

O relatório mantém os nove migrations de identidade, 59 grupos, 27 rejeições, 27 disputas e bloqueios, 12 integrações existentes e registra as contagens da autoridade separadamente. Os seis jobs e sete artefatos continuam obrigatórios.
