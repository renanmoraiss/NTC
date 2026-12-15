# Recuperação de rascunhos com imagens bloqueadas — Fase 07

## Base homologada

PR #140 consolidado em 2015f7e6fdf0dcce9505c9cdcfb18eff4e57cdb6. [CI #1011 pré-merge](https://github.com/renanmoraiss/NTC/actions/runs/49445272446) e [CI #1012 pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/49446331536): seis jobs e sete artefatos por execução. No pós-merge, SHA-256 e CRC dos sete ZIPs conferidos, quatro relatórios Playwright vinculados ao SHA e run com 214 testes aprovados, zero falhas, instabilidades ou omissões, 16 PNGs estruturalmente válidos. Logs confirmam 87 unitários em cada sistema, Prettier, 27 cenários concorrentes, 13 HTTP administrativos, decisões de direitos concorrentes, revogação, referência bloqueada, histórico e Chromium. A main corresponde ao merge.

## Recuperação mínima

O bloqueio de referência revogada impede a reabertura normal. Os comandos repair-check por slug e repair por ID existem somente no endpoint integrado de rascunhos. A consulta exige MFA e draft.update; se a revisão estiver submetida ou aprovada, exige também review.decide. Rascunhos importados, inconsistentes ou alheios a autores continuam fechados. O plano retorna apenas ID, revisão, ciclo e posições dos blocos inválidos, sem título, texto, ID de mídia ou bytes. Categorias inválidas continuam bloqueadas e requerem outra operação. O serviço calcula a remoção de todos os blocos de imagem inelegíveis, preservando ordem dos demais, categorias e conteúdo escalar. Não há alteração no direito de mídia nem exclusão do arquivo. Sem blocos inválidos, não há recuperação.

A confirmação exige as posições exatas, a revisão e o ciclo atuais. Recalcula o plano sob o lock transacional da autoridade MFA e os locks editoriais; conflito de revisão, ciclo ou posições recusa a operação. Nova versão nativa, versão anterior preservada conforme retenção de dez, marcador de revisão redefinido para editing com review_revision nulo e ciclo preservado. O próximo submit incrementa o ciclo. Auditoria draft.repair na mesma transação. O editor mostra posições, exige confirmação e só abre conteúdo já saneado após resposta válida. A prévia normal e a restauração de versões com referências inválidas continuam fechadas. A regra não corrige categorias, conteúdo estrutural incompatível ou conteúdo publicado.

## Provas e marco de auditoria

Testes novos: plano ausente quando referências estão válidas, posição divergente, confirmação ausente, rollback de auditoria, duas chamadas concorrentes com um vencedor, preservação do conteúdo, revisão antiga recusada, recuperação de aprovado exclusivamente por revisor e invalidação do marcador e da decisão anterior. Chromium: criar rascunho sintético com imagem autorizada, revogar, consultar posições, confirmar e verificar nova revisão e texto preservado. Shell exige três recuperações auditadas, cinco submissões, três aprovações e limpeza dos marcadores; guard exige a evidência antes do descarte. A prova visual local tem uma entrada sintética adicional.

O roadmap registra a revisão independente ao final da fase 07, antes da fase 08. Publicação controlada ainda não implementada; sem deploy, rota pública, alteração de dados institucionais ou migrations históricas. Prettier fixado e novas provas PostgreSQL/Chromium indisponíveis localmente; manter PR em draft até CI integral.

## Revisão R01 após a auditoria independente

O contrato candidato passa a reparar também categorias indisponíveis e imagens sem binário gerenciado. As duas listas de posições são obrigatórias, podendo uma delas ser vazia. As listas são recalculadas sob lock; nenhum ID de referência inválida é divulgado pelo plano. A retirada de referências preserva os demais blocos, categorias e escalares. A devolução de aprovação válida ou legada é uma operação distinta, sem remoção de referências. Consulte a [matriz e critérios R01](cms-audit-remediation.md); as contagens e restrições anteriores são históricas, não o contrato candidato. Homologação pendente.
