# ADR 0001 — interface local e integração com WordPress

Data: 12/11/2026. Estado: **decisão de desenvolvimento local adotada; arquitetura de produção proposta e pendente de aprovação**.

## Contexto e evidências

O briefing autoriza reconstruir a interface local em Next.js sem substituir automaticamente o WordPress. O conteúdo e suas URLs devem permanecer fiéis à fonte institucional. Esta decisão não autoriza publicação, migração, acesso administrativo nem alteração do site existente.

A auditoria pública desta execução encontrou respostas HTTP 200 na API REST e no sitemap. Foram identificadas 83 URLs nos sitemaps: 24 posts, 17 páginas, 17 `dt_logos`, 14 `dt_team`, 1 `dt_gallery`, 4 categorias de posts, 3 categorias de logos, 2 categorias de equipe e 1 categoria de galeria. Isso constitui um universo público inicial, não prova de completude do WordPress. Mídias, arquivos, itens não indexados, revisões e conteúdo privado podem não estar representados.

O HTML público referencia `/wp-content/themes/ntc/`, recursos associados ao The7 e ao WPBakery. Foram observados seis formulários `dt-contact-form` e Contact Form 7 na página de contato. Esses sinais indicam dependências a investigar; nomes de arquivos e parâmetros de versão em URLs não comprovam a versão instalada, a licença ou o conjunto completo de plugins. Os tipos personalizados, shortcodes, widgets e renderização de formulários precisam de comparação específica. Consultar o inventário desta execução para as URLs e evidências detalhadas.

Permanecem desconhecidos: provedor e plano de hospedagem, suporte a processos Node, PHP e banco instalados, backups, custos, licenças, fluxo editorial, configurações dos formulários, destinatários, capacidade de manutenção e autenticação dos serviços. Não foram acessadas áreas administrativas.

## Alternativas

| Critério             | A — Next.js com WordPress headless                                                                                    | B — tema WordPress moderno                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Hospedagem           | CMS PHP/banco e frontend Node ou exportação estática; runtime, cache e operação adicionais precisam de confirmação    | Pode aproveitar PHP/banco existentes; TypeScript pode ser compilado no CI                          |
| Edição               | Mantém CMS; preview, blocos e metadados exigem integração                                                             | Maior continuidade com editor, preview, permalinks e recursos nativos                              |
| Conteúdo e histórico | REST fornece conteúdo público; CPT, shortcodes, galerias e widgets precisam de contratos e renderizadores compatíveis | Menor distância do legado, mas troca de tema pode alterar widgets, shortcodes e apresentação       |
| Formulários          | Requer integração explícita com cada fluxo; nenhum plugin pode ser considerado compatível automaticamente             | Pode reutilizar mecanismos existentes após validação do novo tema e seus scripts                   |
| URLs e SEO           | Rotas, canonical, metadados, sitemap e redirects precisam reproduzir o mapa original                                  | Infraestrutura existente pode ser mantida; efeitos do tema e plugins precisam de regressão         |
| Segurança            | Duas aplicações e interfaces a manter; separar leitura pública, segredos e envio                                      | Core, tema e plugins continuam exigindo manutenção; menor número de serviços não garante segurança |
| Desempenho           | Renderização no servidor, pré-renderização e cache; atualização do cache precisa ser correta                          | Cache de página, mídia e assets; resultado depende do tema e hospedagem                            |
| Operação             | Exige capacidade em Next/Node e WordPress, monitoramento e recuperação de ambos                                       | Exige capacidade em WordPress/PHP, ferramentas de build e manutenção do tema                       |
| Custos               | Possível custo adicional de runtime, cache, observabilidade e suporte; sem valores estimados                          | Pode aproveitar infraestrutura existente; esforço de adaptação e licenças ainda desconhecido       |

Alternativa C: exportar conteúdo para outro CMS ou um repositório próprio não apresenta vantagem comprovada nesta etapa. Acrescentaria migração e mudança editorial. Não adotada. Exportação estática de Next é uma modalidade possível de A, não uma justificativa para eliminar o CMS: requer reconstrução após alterações e uma solução separada para funções de servidor e envio.

## Decisão local

1. Construir aplicação modular em Next.js, React, App Router, TypeScript strict e CSS Modules, sem funcionalidades experimentais necessárias à entrega.
2. Preservar o WordPress como fonte oficial. A base local usa somente dados públicos verificados e registra sua procedência. Ela não é um CMS substituto nem prova de migração concluída.
3. Separar dados institucionais, navegação, componentes de apresentação e futuras integrações. Manter URLs originais no inventário, inclusive quando a página local ainda não existe.
4. Não inserir HTML remoto diretamente sem política de sanitização e testes. Renderização de shortcodes e componentes do legado depende de inventário e aprovação de equivalência.
5. Não criar envio fictício. Até a integração ser validada, o fluxo oficial pode ser acessado por link claro; formulário local não deve afirmar recebimento.
6. Não indexar a aplicação local como site oficial. Configuração de produção e SEO serão reavaliados antes de qualquer implantação autorizada.

Versões consultadas e confirmadas no registro npm durante esta execução: Next.js 16.4.6 e React 19.3.1. O ambiente possui Node.js 24.21.0 LTS e npm 11.19.0. Dependências devem permanecer fixadas no manifesto e lockfile. A escolha da linha 16 considera suporte ativo e patches de segurança, não apenas novidade. A linha Node 24 fornece base LTS compatível; o mínimo técnico de Next, Node 20.9, não é a versão recomendada para este projeto.

## Condições para decidir a produção

- Obter levantamento autorizado de hospedagem, plugins, licenças, backups e custos; verificar se a equipe consegue manter uma ou duas aplicações.
- Confrontar a descoberta pública com exportação autorizada: páginas, posts, CPT, taxonomias, mídias, metadados, menus, shortcodes e recursos não presentes nos sitemaps.
- Demonstrar renderização integral de conteúdo técnico e histórico, incluindo documentos e galerias, com evidência na matriz de preservação.
- Inventariar e testar todos os contratos de formulários, incluindo campos, validações, anexos, confirmação, entrega e falhas em ambiente autorizado.
- Validar edição e preview com a equipe; definir atualização e invalidação de cache caso a alternativa A seja escolhida.
- Validar URLs, SEO, acessibilidade, desempenho e recuperação; aprovar a arquitetura antes de compromissos irreversíveis.

Se houver dependência forte de plugins/shortcodes e hospedagem restrita a PHP, a alternativa B pode apresentar menor custo operacional. Se houver runtime adequado, capacidade de manutenção e paridade comprovada de conteúdo/formulários, A permite seguir a preferência frontend do briefing. Esta conclusão é condicional, não uma afirmação sobre recursos ainda não inspecionados.

## Fontes técnicas consultadas

- [Next.js: requisitos de instalação](https://nextjs.org/docs/app/getting-started/installation), [política de suporte](https://nextjs.org/support-policy) e [patches de novembro de 2026](https://nextjs.org/blog/november-2026-security-release).
- [React: versões](https://react.dev/versions) e [Node.js: ciclo de suporte](https://nodejs.org/en/about/previous-releases).
- [WordPress: REST API](https://developer.wordpress.org/rest-api/), [descoberta da API](https://developer.wordpress.org/rest-api/using-the-rest-api/discovery/) e [estrutura de temas](https://developer.wordpress.org/themes/core-concepts/theme-structure/).
- [Next.js: hospedagem própria](https://nextjs.org/docs/app/guides/self-hosting) e [limites da exportação estática](https://nextjs.org/docs/app/guides/static-exports).

As fontes WordPress descrevem capacidades gerais. Elas não comprovam a configuração específica do NTC, que depende da auditoria institucional.
