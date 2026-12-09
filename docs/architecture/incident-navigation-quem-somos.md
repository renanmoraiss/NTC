# Incidente de homologação — navegação Quem Somos

## Evidência

PR #79, commit 37e92085a30ea100c2233e044ae1c6ff9ca1f2bb, execução 48324490294, job Windows 148375762009, artefato browser-evidence-windows 16296198007. A suíte Linux, CMS Foundation e PostgreSQL passaram. Windows reprovou no teste de navegação Quem Somos; o gate recusou corretamente a homologação.

O trace preservado demonstra que a página respondeu ao GET de verificação, o menu hidratou, expandiu e o link correto recebeu o clique. A URL permaneceu na home até expirar a asserção de 15 segundos. O pedido RSC de navegação retornou HTTP 200 em aproximadamente 16,58 segundos, com 16,46 segundos de recebimento. O mesmo trace registra 25 pedidos RSC de prefetch antes do pedido de navegação. Não há erro de console registrado nesse trace.

A duração observada e os prefetches são evidência de atraso e carga especulativa, mas não isolam a causa do atraso. Não atribuir o incidente exclusivamente a CPU, rede, Next.js ou recursos do runner sem medição adicional.

## Mitigação e critérios

Desabilitar prefetch automático nos links do cabeçalho (desktop e mobile), mantendo Next Link, href, fechamento do menu e semântica de navegação por teclado. A navegação continua cliente-side quando aplicável; a busca da rota ocorre sob demanda. A decisão reduz pedidos especulativos de um cabeçalho presente em todas as páginas dinâmicas, mas pode aumentar a latência inicial de links que antes estavam em cache. Não mudar conteúdo, CSS, rotas, CSP ou timeouts.

Preservar a suíte completa sem retries, o relatório Windows principal e as cinco repetições de Parceiros. Depois delas, executar cinco repetições de Quem Somos e publicar seu relatório separado, inclusive em falha; ausência de arquivos reprova o upload. O gate continua exigindo os quatro jobs e os quatro IDs anteriores; a nova evidência é obrigatória pelo sucesso do job Windows.

Não declarar causa raiz resolvida ou homologação concluída antes de observar o resultado completo no novo commit e na main pós-merge. A execução anterior permanece registrada como falha.
