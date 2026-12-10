# CMS — registro de chaves MFA (03C.2B.3B.1)

Estado: experimental, sem material criptográfico, credenciais ou integração de runtime.

A migration 007 cria um registro persistente de versões de chave e um controle singleton. Somente o proprietário experimental pode operar as funções invoker. Nenhuma capacidade de convites ou MFA recebe grants adicionais. Não há associação com fatores existentes.

## Invariantes

- Uma única versão ativa, inicialização com versão esperada zero e rotação compare-and-set.
- Identificador UUID opaco e único por versão; material novo e exclusivo deverá ser garantido pelo provedor, não pelo UUID.
- Versão anterior permanece decrypt_only, sem reativação, alteração de identidade ou remoção.
- Orçamento de 1.048.576 reservas por versão. O contador não regride; operações concorrentes serializam no singleton.
- Reserva exige versão e identificador ativos e corretos; não retorna silenciosamente uma versão diferente.

## Contrato futuro de integração

O ordinal é contabilidade, não nonce. Antes de cada cifragem, o adaptador deverá reservar em transação independente, confirmar COMMIT durável e somente então efetuar uma única cifragem. Rollback antes da cifragem não utiliza nonce. Falha após commit, timeout ou resultado indeterminado consome ou abandona a tentativa; nunca reutilizar uma reserva nem repetir automaticamente. O limite experimental reduz a exposição de nonces aleatórios de 96 bits; não substitui geração criptográfica, unicidade por chave, análise do volume nem controles do provedor.

A rotação impede novas reservas na versão anterior, mas reservas já confirmadas podem estar em trânsito. A futura integração precisa bloquear publicação de novas inscrições em versão antiga, sem recuperar reservas. A chave anterior é preservada para abrir envelopes legítimos; não existe recriptografia, revogação emergencial ou destruição neste marco. Após restauração que possa regredir contadores, bloquear novas cifragens e provisionar material novo, com versionamento monotônico reconciliado externamente. Não reutilizar material legado, nem compartilhar a chave com outros serviços.

Não armazenar material bruto no banco, logs, variáveis de build ou Git. O KMS ou provedor autenticado deverá validar identidade imutável do material e autorizar o uso por operação. O serviço de verificação e o formato AES-GCM existente permanecem inalterados até a próxima entrega.

## Homologação

Seis grupos SQL adicionais e três disputas concorrentes com bloqueios observados: último uso, rotação concorrente e reserva obsoleta após rotação. A aproximação do limite por UPDATE é exclusiva do proprietário no schema descartável. Critérios: sete migrations, 47 grupos SQL, 21 rejeições, 23 cenários e bloqueios reais, seis integrações MFA e sete artefatos nos seis jobs existentes. Não equivale a prova de segurança de KMS ou recuperação após desastre.

A etapa [03C.2B.3B.2A](cms-mfa-enrollment.md) introduz a fronteira de reserva e publicação. A integração do provedor, confirmação de commit, recuperação e política de retenção permanecem pendentes. A autenticação primária e as sessões continuam pendentes.
