# Incidente de homologação — navegação Quem Somos

## Evidência

PR #79, commit 37e92085a30ea100c2233e044ae1c6ff9ca1f2bb, execução 48324490294, job Windows 148375762009, artefato browser-evidence-windows 16296198007. A suíte Linux, CMS Foundation e PostgreSQL passaram. Windows reprovou no teste de navegação Quem Somos; o gate recusou corretamente a homologação.

O trace preservado demonstra que a página respondeu ao GET de verificação, o menu hidratou, expandiu e o link correto recebeu o clique. A URL permaneceu na home até expirar a asserção de 15 segundos. O pedido RSC de navegação retornou HTTP 200 em aproximadamente 16,58 segundos, com 16,46 segundos de recebimento. O mesmo trace registra 25 pedidos RSC de prefetch antes do pedido de navegação. Não há erro de console registrado nesse trace.

A duração observada e os prefetches são evidência de atraso e carga especulativa, mas não isolam a causa do atraso. Não atribuir o incidente exclusivamente a CPU, rede, Next.js ou recursos do runner sem medição adicional.

## Mitigação e critérios

Desabilitar prefetch automático nos links do cabeçalho (desktop e mobile), mantendo Next Link, href, fechamento do menu e semântica de navegação por teclado. A navegação continua cliente-side quando aplicável; a busca da rota ocorre sob demanda. A decisão reduz pedidos especulativos de um cabeçalho presente em todas as páginas dinâmicas, mas pode aumentar a latência inicial de links que antes estavam em cache. Não mudar conteúdo, CSS, rotas, CSP ou timeouts.

Preservar a suíte completa sem retries, o relatório Windows principal e as cinco repetições de Parceiros. Depois delas, executar cinco repetições de Quem Somos e publicar seu relatório separado, inclusive em falha; ausência de arquivos reprova o upload. O gate continua exigindo os quatro jobs e os quatro IDs anteriores; a nova evidência é obrigatória pelo sucesso do job Windows.

Não declarar causa raiz resolvida ou homologação concluída antes de observar o resultado completo no novo commit e na main pós-merge. A execução anterior permanece registrada como falha.

## Recorrência — Parceiros no PR #94

Commit 7ba44e4980475b7378d38818f9867b8e14f171a3, execução 48626729932, job Windows 149439375439, artefato browser-evidence-windows-partners 16446187332. Quatro das cinco repetições passaram; uma permaneceu na Home. O trace registra GET direto de Parceiros com HTTP 200 em 86,252 ms e requisição RSC de navegação com HTTP 200 em 26.052,084 ms, dos quais 26.035,628 ms no recebimento. Doze requisições de prefetch RSC anteriores constam do trace. O limite existente de 15 segundos não foi satisfeito. O PostgreSQL, a suíte Linux e os demais jobs de CMS passaram.

Para eliminar a dependência do transporte RSC nesse caminho de navegação, os links compartilhados das abas institucionais e submenus do cabeçalho desktop/mobile passam a usar âncoras HTML nativas. Preservar href, aria-current, estilos e handlers de fechamento, além dos demais links do cabeçalho e das transições internas do conteúdo. A escolha recarrega o documento nas abas institucionais, com possível custo de tráfego e reidratação; não altera conteúdo ou URL. Não significa que a origem da lentidão do RSC foi eliminada.

A regressão de cada aba passa a exigir evidência de requisição de navegação do documento principal, além da URL, título e aria-current já exigidos. Manter todas as cinco repetições de Parceiros e Quem Somos, zero retries, os timeouts originais e os sete artefatos obrigatórios. Não declarar a correção homologada antes de aprovação completa do CI.
