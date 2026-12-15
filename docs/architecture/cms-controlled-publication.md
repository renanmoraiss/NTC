# Publicação editorial controlada — Fase 07

## Base homologada

PR #141 consolidado em 92d8c9d0945d69b2c191e530e3baab6d0d95bb1a. [CI #1013 pré-merge](https://github.com/renanmoraiss/NTC/actions/runs/49448053639) e [CI #1014 pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/49449029195): seis jobs e sete artefatos por execução. No pós-merge, SHA-256 e CRC dos sete ZIPs conferidos, quatro relatórios Playwright vinculados ao SHA e run com 214 testes aprovados, zero falhas, instabilidades ou omissões, 16 PNGs estruturalmente válidos. PostgreSQL: 32 verificações, dez migrations, 27 cenários e bloqueios, journal válido. CMS: 13 HTTP originais; logs confirmam 87 unitários em cada sistema, Prettier, recuperação de imagem bloqueada no Chromium, preservação de texto, auditoria editorial e descarte da fixture.

## Contrato

Na aprovação, capturar a lista ordenada de ID, SHA-256 e rodada vigente de direitos das imagens gerenciadas. Rascunhos que referenciam metadados legados sem binário continuam aptos à aprovação editorial anterior, porém não à publicação controlada. Para texto sem imagens a lista é vazia. A aprovação não publica.

Os comandos publish-check (slug) e publish (ID, revisão, ciclo e confirmação) usam o endpoint JSON integrado de rascunhos, com MFA e content.publish (editor/administrador). Conferem a revisão aprovada exata, estado, igualdade estrutural entre base e versão, direitos atuais e lista da aprovação. O servidor não recebe novo conteúdo, slug, data, proprietário nem status para gravar. Se os direitos forem revogados e reautorizados, a rodada diferente não recupera automaticamente a elegibilidade. A confirmação cria uma versão nativa published, marca a linha base published com timestamp do banco, preserva a revisão aprovada anterior, mantém retenção de dez versões e registra o marcador e evento content.publish atomicamente. Falha da auditoria desfaz toda a mudança. O caminho de rascunhos continua fechado para registros publicados.

O comando publication consulta somente o recibo administrativo por slug, com MFA e escopo de leitura. Compara base, versão publicada e revisão aprovada, status, timestamps, vínculos, estrutura e direitos vigentes. Revogação ou nova rodada invalida o recibo, mesmo se a mídia voltar a ser autorizada. O status nativo published isoladamente não comprova elegibilidade: a listagem administrativa ainda é apenas metadado, e nenhum adaptador público pode confiar somente nele. Não serve bytes, HTML público ou JSON público. A interface exige verificar a revisão aprovada e confirmar explicitamente; limpa planos e recibos ao iniciar nova operação, ocultar ou negar acesso. Decisão editorial exige formulário correspondente à revisão salva.

## Provas novas

HTTP: recusa de autor, recibo antes da publicação, rodada obsoleta, ausência de confirmação, rollback de auditoria, publicação concorrente com um vencedor, releitura nativa e retenção, recusa de rascunho publicado e consulta privada. Imagens: publicação com binário e direitos gerenciados, revogação bloqueia recibo e nova publicação, reautorização não reativa aprovação antiga, novo ciclo registrado. Chromium: bloqueio de referência legada sem binário, publicação de rascunho recuperado e aprovado, confirmação, releitura privada e limpeza após recusa de sessão. Shell exige três eventos de publicação, oito submissões, seis aprovações, três autorizações e três revogações de mídia, preservando os demais gates. O grupo HTTP e o grupo Chromium recebem orçamento independente exclusivamente na fixture descartável; nenhum limite de runtime ou prova de saturação foi reduzido.

## Limites e próximos passos

A publicação é experimental e terminal nesta entrega: retirada formal, reabertura editorial com novo ciclo, recuperação de aprovação com direitos reautorizados e preservação de histórico de retirada ainda precisam ser implementadas. O recibo deixa de ser elegível após revogação, mas o estado nativo não é rebaixado automaticamente. Nenhuma rota pública, migração de produção, alteração de conteúdo institucional, deploy ou integração pública. Não inferir autorização institucional da aprovação experimental. A recuperação de categorias inválidas e a política de retenção definitiva também permanecem pendentes. Auditoria independente do fechamento da fase 07 registrada no roadmap; ainda não iniciar a fase 08.

Prettier 3.10.1 fixado, PostgreSQL 18.7 e novas provas integradas não executados localmente. Manter draft até aprovação integral do CI oficial. Sem alterações de migrations históricas, workflows, dependências ou critérios do gate.
