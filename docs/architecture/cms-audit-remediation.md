# Remediação da auditoria independente — NTC Website 2.0

## Referência e governança

Relatório entregue pelo mantenedor em 15/12/2026, arquivo NTC-auditoria-9d0b125(1).md, SHA-256 3ddeff54a26f398578c69819d35cd28bccd1bece989f1dea80c415356c7a1b63. Commit auditado 9d0b1255c16a3ca8246572b07313e071b496705b (PR #143), árvore informada 97d7cdab5694f9e770533186ec587ae9b2473f51. CI #1025 e #1026 aprovados. A auditoria relata 48 achados (18 P1, 25 P2, 4 P3, 1 P4, nenhum P0); 22 comprovados, 20 limitações, cinco riscos plausíveis e uma hipótese. O relatório não certifica segurança nem produção. Dois impasses foram reproduzidos com SQL simulado, não com banco privado. O acervo de 367 registros não foi diretamente consultado.

O relatório independente é referência de trabalho, não substitui o ADR Payload-first. Cada achado deve ser tratado, verificado e vinculado a evidência de resolução ou decisão justificada. Nenhum achado é encerrado por documentação ou CI verde sem prova específica. Não abrir a Fase 08 antes de concluir R01–R06 e rever os bloqueantes. Repetir revisão independente antes do lançamento. Preservar política de mídia do mantenedor: sem aprovação jurídica por imagem, sem segundo aprovador ou documento obrigatório. Manter limites técnicos proporcionais, sem reintroduzir autoridade paralela.

## Registro de todos os achados e incrementos

| Incremento | Achados                      | Escopo                                                                     | Marco         | Estado inicial                       |
| ---------- | ---------------------------- | -------------------------------------------------------------------------- | ------------- | ------------------------------------ |
| R01        | F01, F02, F05                | Aprovação incompleta, devolução e reparo de referências                    | Preparação 07 | Implementação candidata; CI pendente |
| R02        | F03, F04                     | Preservação de edição e validação coerente                                 | Preparação 07 | Aberto                               |
| R03        | F07, F08                     | Recibos por ciclo, proveniência e retenção                                 | Preparação 07 | Aberto                               |
| R04        | F09, F10, F11, F12, F31, F33 | Adoção de registros, contrato de conteúdo, serviços, URLs e links          | Preparação 07 | Aberto                               |
| R05        | F13, F14, F15, F16           | Armazenamento único, biblioteca compartilhada, referências e ciclo de vida | Preparação 07 | Aberto                               |
| R06        | F37, F38, F39, F40, F42      | Evidências, cobertura, disputa real, reprodutibilidade e documentação      | Preparação 07 | Aberto                               |
| R07        | F17, F19, F20                | Runtime de produto, acoplamento e dependências explícitas                  | 08            | Aberto                               |
| R08        | F18                          | Migrations definitivas e adoção idempotente                                | 08            | Aberto                               |
| R09        | F06, F34, F35, F45, F46      | Revisão paralela, prévia, gestão, ergonomia e atualização do painel        | 08            | Aberto                               |
| R10        | F29, F30, F32                | Projeção publicada, invalidação e paginação                                | 08            | Aberto                               |
| R11        | F25, F26                     | Contas, recuperação institucional e custódia de chaves                     | 08–09         | Aberto                               |
| R12        | F21, F22, F23, F24, F43      | Locks, conversão, custo SQL, commit incerto e observabilidade              | 08–09         | Aberto                               |
| R13        | F27, F28, F44                | Infraestrutura, recuperação e operação                                     | 09            | Aberto                               |
| R14        | F36, F47                     | Acessibilidade e aceite institucional de contato                           | 09            | Aberto                               |
| R15        | F41, F48                     | Governança, proteção de merge e corte reversível                           | 10            | Aberto                               |

Os 48 identificadores aparecem uma única vez na matriz. R01–R06 são preparatórios em isolamento, não a entrega integral da Fase 08. Confirmar o estado de cada achado nos SHAs posteriores; a lista é ajustável a evidências novas, não compromisso de exatamente 15 PRs. Dados privados, DNS, contratação, mudanças de proteção de branch e deploy dependem de autorização separada.

## R01 — contrato candidato e aceite

F01: aprovação de conteúdo com imagem sem binário gerenciado retorna conflito, sem gravar aprovação. A consulta de reparo aponta posições de imagens tecnicamente inelegíveis, inclusive sem binário; não exige aprovação de direitos. A seleção legada permanece experimental até R05. F02: categorias inelegíveis recebem posições distintas, inclusive sem imagens. Recalcular os dois conjuntos sob lock com revisão e ciclo, validar resultado integral e confirmar remoção explicitamente. Preservar os demais blocos, escalares e categorias válidas; nova versão invalida a decisão anterior. F05: editor/administrador com MFA pode devolver aprovação à edição por plano mínimo e confirmação de ID, revisão e ciclo. Estado editing, review_revision e approval_media nulos no mesmo commit, revisão preservada e novo submit obrigatório; evento review.return. A ação documenta devolução para correção, sem texto livre em logs; a justificativa por ciclo fica no desenho de recibos R03. A devolução não depende da disponibilidade de referências e não publica. Rascunhos com referências inválidas podem então ser recuperados. O serviço continua limitado a registros gerenciados e estruturalmente coerentes.

Testes novos: recusa de aprovação sem binário, preparação sintética explícita de aprovação legada, retorno à edição, reparo combinado e isolado de categorias, plano obsoleto, preservação de texto, recusa de autor sobre revisão congelada, rollback, substituição por imagem carregada validamente e novo ciclo. Devolução de aprovação válida, corrida com dois operadores e tentativa de publicação/decisão obsoleta; navegador confirma devolução e nova submissão. Contagens integradas esperadas: 14 submissões, 10 aprovações, seis reparos, três devoluções, seis ingestões; quatro publicações e três retiradas de conteúdo permanecem. Reinicialização do orçamento de admissão somente entre suítes independentes na fixture descartável, sem redução do limite efetivo de runtime ou remoção das provas de saturação.

Estado: implementação candidata. Prettier fixado e PostgreSQL/Chromium oficiais ainda não executados localmente. Exigir seis jobs, sete artefatos pré/pós-merge e confirmação das provas antes de fechar F01/F02/F05. A hipótese F39 sobre disputas entre processos continua aberta; concorrência de comandos por HTTP não equivale a demonstrar espera entre transações independentes. Nenhum acesso a banco privado ou alteração do site público.

## R02A — F04: coerência dos limites de edição

Separação incremental de R02: o editor exibe os bytes UTF-8 da estrutura (3000) e da solicitação (4096) separadamente, usa o mesmo cálculo e contrato estrutural da persistência e bloqueia somente a gravação local inválida. Leitura e recuperação continuam disponíveis. Nenhum limite de transporte, banco ou referência foi relaxado. Provas candidatas: cinco parágrafos de 540 caracteres ASCII ultrapassam a estrutura sem ultrapassar a solicitação; recusa HTTP, contagem multibyte e Chromium mostrando o bloqueio e a recuperação após remover os blocos. F03 (preservação privada de alterações, revalidação de sessão e conflitos) permanece aberto e exige provas próprias. Não abrir Fase 08. CI integral pendente.

## R02B.1 — F03: fronteira de revalidação de sessão

Primeiro incremento da preservação de edição: `session-check` na fronteira de rascunhos devolve somente um vínculo HMAC de apresentação, derivado de domínio separado, escopo, conta, papel e SID nativo, após autorização MFA sob lock existente. Não é token, não substitui cookie ou permissão, não introduz persistência. Quando enviado, `X-NTC-Draft-Session` é comparado na mesma transação antes de executar qualquer comando editorial; divergência recusa a operação. Cabeçalho opcional nesta etapa para manter os clientes atuais; a interface ainda não retém texto oculto. Provas candidatas: ausência de sessão, senha sem MFA, campos extras, vínculo estável na mesma sessão, conta distinta, vínculo inválido, leitura autorizada e ausência de escrita cruzada. Restam provas de sessões distintas da mesma conta, revogação/expiração, comparação e retenção exclusivamente em memória no navegador. F03 não encerrado; Fase 08 continua bloqueada. R02A integrada no SHA 4b59eadfde1f75e6d6fb10cc5616833a161f9a0b, execução 49527585489 com seis jobs e sete artefatos. Exigir CI integral deste incremento.

### Incidente pré-merge do PR #147

Execução 49529014729: Linux e Windows falharam no mesmo teste estático de segurança (50/51), que exigia callback com dois parâmetros e não reconhecia a inclusão de `session`. As etapas posteriores não foram executadas nesses jobs. A correção mantém a autorização transacional obrigatória e amplia o guard para conferir o callback de três parâmetros, cabeçalho, derivação do vínculo e recusa antes do comando de escrita. Nenhum teste removido, nenhuma tolerância de falhas ou alteração do runtime. A nova homologação integral continua obrigatória.
