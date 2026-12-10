# CMS — serviço de inscrição MFA (03C.2B.3B.2B)

Estado: experimento interno, sem endpoint, driver de produção, credenciais ou grants de runtime.

O módulo mfa-enrollment recebe uma conexão exclusiva e um provedor de cifragem confiável. Reserva com READ COMMITTED e synchronous_commit on; exige command tag COMMIT antes de chamar o provedor. O provedor recebe uma cópia do segredo e o vínculo de conta, fator, versão e identificador de chave. A publicação usa nova transação, passando somente o envelope e identificadores ao SQL. Retorna o ID do fator após COMMIT confirmado.

## Contratos

O adaptador de banco deve usar a resposta real do protocolo, não inferir sucesso pela ausência de erro, fornecer conexão sem transação anterior, limitar a duração das operações e descartar conexões quando solicitado. Se release falhar, não retornar sucesso; o adaptador é responsável por isolar o recurso. Resultado indeterminado não autoriza retry ou devolução de orçamento.

O adaptador local createLocalMfaSealer é apenas uma ponte para a primitiva AES-GCM existente. O resolvedor confiável transfere uma cópia dedicada do material identificado por versão e UUID imutável. O adaptador valida o vínculo e limpa a cópia. O serviço limpa sua cópia do segredo, valida os tamanhos do envelope e não mantém locks de banco durante a cifragem. A limpeza de buffers não é garantia de eliminação de todas as cópias no runtime. O provedor é responsável por não repetir cifragens, não reter dados, não expor diagnóstico e aplicar limites de tempo. Não há KMS ou armazenamento de material implementado.

A reserva confirmada é abandonada se o provedor ou a publicação falhar. O SQL recusa a versão obsoleta após rotação e conserva a reserva. O proprietário experimental ainda pode acessar primitivas legadas; o futuro runtime não pode receber seus privilégios.

## Evidências

Dez testes Node verificam ordem, envelope autenticado, limpeza de cópias, falhas de commit, command tag ROLLBACK, release, provedor, identidade incorreta, envelope inválido e contexto inválido. Três cenários integrados com PostgreSQL verificam publicação real, orçamento preservado após falha e rotação entre cifragem e publicação. A fixture psql habilita a saída do command tag para COMMIT e não serve como driver de runtime.

Manter oito migrations, 53 grupos SQL, 24 rejeições, 25 bloqueios e cenários concorrentes, seis integrações anteriores, seis jobs e sete artefatos. Os três cenários adicionais são verificações integradas, não disputas concorrentes adicionais.

## Pendências

A etapa [03C.2B.3B.3A](cms-mfa-key-recovery.md) introduz a barreira local de recuperação e inventário. Provedor real de material exclusivo com identidade verificável, reconciliação externa, política de retenção, driver, grants de inscrição e prova primária permanecem pendentes. Recuperação de MFA, limitação de abuso, sessões e auditoria permanecem pendentes. Não utilizar em produção.
