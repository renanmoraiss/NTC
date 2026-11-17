# Modelo inicial de ameaças e controles

Data: 12/11/2026. Escopo: base local de desenvolvimento e requisitos para futuras integrações. Este documento descreve controles e critérios de validação; não é certificação de segurança nem declaração de que todos os controles de produção já estão implementados. Os resultados executados devem constar no relatório de testes da entrega.

## Ativos e fronteiras

Ativos: integridade do conteúdo institucional, URLs históricas, solicitações técnicas, documentos e anexos, disponibilidade do contato, credenciais futuras, repositório e pipeline. Dados enviados por visitantes não devem entrar em fixtures, snapshots públicos, commits ou logs de teste.

Fronteiras: navegador/aplicação; aplicação/fonte WordPress; aplicação/futuro serviço de formulários; CI/registro de dependências; ambiente local/homologação/produção. Nesta execução não há autorização de escrita no WordPress, envio real, acesso administrativo ou publicação.

## Riscos e critérios

| Risco                                              | Tratamento previsto                                                                                                                     | Evidência necessária                                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Conteúdo alterado ou omitido na reconstrução       | Procedência, inventário, matriz por URL e comparação de textos, mídia e recursos                                                        | Confronto automatizado quando possível e revisão institucional; aparência não prova preservação |
| XSS por HTML, metadados ou SVG do CMS              | Escape padrão do React; política explícita de sanitização antes de renderizar HTML remoto; não executar scripts ou shortcodes recebidos | Testes com conteúdo malicioso e revisão dos pontos de HTML bruto                                |
| SSRF em busca de URLs ou mídia                     | Origem HTTPS e caminhos permitidos; não aceitar destino arbitrário de usuário; timeout, tamanho máximo e validação de redirects         | Testes do adaptador quando implementado                                                         |
| Exposição de segredos                              | Variáveis apenas no servidor, arquivos locais ignorados e detecção no CI; nenhum segredo em `NEXT_PUBLIC_*`, argumentos ou logs         | Revisão do diff, scanner e inspeção dos artefatos antes de publicar                             |
| Dependência comprometida ou vulnerável             | Versões fixadas, lockfile, instalação reproduzível, auditoria e revisão de atualizações                                                 | Logs reais de instalação/auditoria e tratamento de achados                                      |
| Clickjacking e interpretação incorreta de conteúdo | Cabeçalhos compatíveis com a aplicação e CSP validada                                                                                   | Verificação HTTP e navegador no build real                                                      |
| Abuso e spam em formulários                        | Validação no servidor, limites de tamanho/frequência, mecanismos antiautomação proporcionais e proteção CSRF quando o contrato exigir   | Testes de abuso e falha em homologação autorizada                                               |
| Perda de pedido ou falso sucesso                   | Confirmação somente após aceite real; definir persistência, idempotência, repetição e alerta com responsáveis                           | Confirmar recebimento e testar indisponibilidade sem enviar para produção                       |
| Anexo perigoso                                     | Lista de formatos permitidos, limite de tamanho, verificação de conteúdo, armazenamento isolado e varredura quando aplicável            | Testes específicos antes de habilitar upload                                                    |
| Vazamento por logs/cache                           | Não registrar corpo de formulários ou segredos; nunca colocar dados pessoais em cache público                                           | Revisão da instrumentação e testes de isolamento                                                |
| Homologação indexada ou exposta                    | `noindex` e robots apropriados; autenticação/restrição de acesso quando hospedada                                                       | Verificação de headers/metadados e teste de acesso; robots não é controle de acesso             |
| Falha ou alteração acidental de produção           | Separação de ambientes, publicação manual autorizada, backup e rollback testados                                                        | Checklist de implantação e prova de restauração                                                 |

## Formulários: contrato obrigatório antes de integrar

O inventário público identificou mecanismos diferentes: seis formulários `dt-contact-form` e Contact Form 7 em contato. Uma rota genérica de contato não demonstra paridade com os pedidos técnicos. Para cada formulário, registrar campos, nomes de parâmetros, obrigatoriedade, opções, condicionais, validações, anexos, ações, mensagens e destinos. Destinatários, antispam, retenção e entrega não são comprovados por inspeção de HTML.

Até a implementação do contrato e seus testes, não habilitar envio local para endpoints de produção nem mostrar confirmação fictícia. Links claros para o fluxo oficial preservam o acesso enquanto a integração não está validada. Testes E2E desta base devem permanecer no servidor local; respostas simuladas, quando usadas, devem ser explicitadas como simulações.

Antes de homologar envios, definir com a instituição: responsável pelo pedido, confirmação ao visitante, destino autorizado de teste, tratamento de duplicatas, falha de e-mail, tempo de retenção, acesso a anexos e conteúdo das mensagens. Usar dados artificiais claramente identificados nos testes autorizados; nunca reutilizar solicitações reais como fixtures.

## CSP e operação

Uma política que bloqueia o próprio JavaScript do Next não é um controle validado. Nonces exigem geração por requisição e renderização dinâmica; hashes e exportações estáticas têm restrições diferentes. A política definitiva depende da arquitetura escolhida e das origens necessárias. Remover permissões de desenvolvimento antes de homologar produção e testar navegação, imagens e formulários no build real. [Guia oficial de CSP do Next.js](https://nextjs.org/docs/app/guides/content-security-policy).

Se houver hospedagem própria do Next, avaliar proxy reverso para limites de requisição e proteção do runtime. Essa infraestrutura é futura e não deve ser presumida no ambiente do NTC. [Guia oficial de self-hosting](https://nextjs.org/docs/app/guides/self-hosting).

Leitura pública da API WordPress não requer credenciais de administração. Autenticação por cookie/nonce depende do contexto WordPress; integrações remotas exigem desenho e autorização específicos, com segredo restrito ao servidor. [REST API e autenticação](https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/).

## Controles implementados nesta base

`web/src/proxy.ts` gera um nonce novo a cada resposta; o layout força renderização dinâmica. CSP permite scripts com nonce/strict-dynamic, bloqueia objetos e frames e restringe submissões de formulário à própria origem (`form-action 'self'`). Essa permissão é usada apenas pelos filtros e pela busca via `GET`; nenhum endpoint de envio de solicitações foi habilitado. Formulários de contato continuam preparando `mailto:` no navegador, sem confirmação fictícia de recebimento. `unsafe-eval` é limitado ao modo de desenvolvimento; estilos inline são permitidos para compatibilidade com React/Next Image e não representam uma política estrita de estilos. O E2E validou hidratação, operação do menu e alteração de nonce no build de produção.

Cabeçalhos nosniff, DENY, Referrer-Policy, Permissions-Policy e X-Robots-Tag foram configurados; metadados e robots bloqueiam indexação da prévia. Nenhum HTML remoto é injetado, nenhum dado de formulário é coletado, e não há endpoint de envio local. Imagens são servidas localmente, com remotePatterns vazio. O scanner de padrões de segredos e a auditoria npm integram o CI; suas limitações estão documentadas.

## Revisão de publicação permanece necessária

A revisão de navegação captura conteúdo público com Cheerio em tempo de desenvolvimento. A origem das consultas é limitada ao NTC; imagens raster são baixadas e registradas com hash. A árvore local admite apenas tags e atributos explícitos. O renderer aplica uma segunda lista de permissões e o escape do React; não utiliza `dangerouslySetInnerHTML`, scripts, eventos, estilos ou formulários vindos da fonte. A CSP continua sem origens remotas para imagens. A captura e sua evidência não incluem valores ocultos dos formulários.

Revisar integrações reais e permissões; tratar vulnerabilidades relevantes; confirmar restauração e rollback; executar testes de falha dos formulários; conferir ausência de dados sensíveis em artefatos; validar acesso e indexação por ambiente; registrar responsáveis e pendências aceitas. Nenhum resultado desta primeira execução autoriza concluir a segurança de produção.
