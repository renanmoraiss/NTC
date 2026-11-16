# Auditoria pública inicial — NTC

Consulta: 12/11/2026, fuso America/Sao_Paulo. Fonte primária: [site oficial do NTC](https://www.ntc.eng.br/). Esta auditoria identifica conteúdo e dependências; **não comprova preservação integral nem funcionamento de envios**.

## Método e evidências

Foram consultados páginas públicas, menu, referências cruzadas, resultados de busca, robots.txt, os nove sitemaps e REST público do WordPress. Nenhum acesso administrativo, autenticação, envio de formulário ou alteração de produção foi realizado.

`scripts/audit-public.mjs` reproduz a coleta por GET no domínio oficial. Os JSON desta pasta registram URLs, horário UTC da captura, status HTTP e hashes SHA-256. Campos de segurança dos formulários são registrados apenas pelo nome, sem seus valores. Metadados EXIF de imagens não são armazenados.

- [sitemaps.json](sitemaps.json): 83 URLs declaradas nos nove sitemaps públicos.
- [pages.json](pages.json): 17 páginas publicadas retornadas pela REST.
- [posts.json](posts.json): 24 artigos retornados pela REST.
- [media.json](media.json): catálogo público de mídia, dimensões e derivados, sem download de todo o acervo.
- [wordpress-evidence.json](wordpress-evidence.json): namespaces REST, assets públicos e robots.txt.
- [forms.json](forms.json): estrutura dos sete formulários de contato/orçamento identificados.
- [home-source.json](home-source.json): texto do conteúdo REST da Home, links e imagens do HTML público.
- [downloaded-assets.json](downloaded-assets.json): origem e integridade dos originais utilizados na base local.
- [matriz-preservacao.csv](matriz-preservacao.csv): destinos e estado inicial de migração por URL; descoberta não equivale a implementação.

Reproduzir no PowerShell, a partir da raiz do projeto:

```powershell
node .\scripts\audit-public.mjs
```

A coleta sobrescreve os JSON de evidência com uma nova captura; revisar o diff antes do commit. A matriz CSV é mantida separadamente para preservar os estados de revisão humana. A extração textual normaliza espaços e remove HTML; a comparação final precisa incluir DOM, mídia, documentos, metadados e comportamento.

## Universo identificado

| Origem do sitemap          |   URLs |
| -------------------------- | -----: |
| Artigos `post`             |     24 |
| Páginas `page`             |     17 |
| Parceiros/logos `dt_logos` |     17 |
| Pessoas `dt_team`          |     14 |
| Galerias `dt_gallery`      |      1 |
| Categorias padrão          |      4 |
| Categorias de parceiros    |      3 |
| Categorias de equipe       |      2 |
| Categorias de galeria      |      1 |
| **Total declarado**        | **83** |

Há também arquivos de autor/data, busca e paginação fora desse total. Os números são uma fotografia do conteúdo público, não uma garantia de completude do CMS: rascunhos, itens privados, revisões, arquivos órfãos e configurações exigem exportação ou acesso autorizado posterior.

O menu contém 16 destinos, incluindo a Home. A página `/880-2/`, intitulada “teste”, aparece na REST e no sitemap sem constar no menu. Deve permanecer inventariada; seu destino precisa de decisão humana, mesmo que pareça conteúdo de teste.

### Navegação principal

| Grupo                               | Destinos existentes                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Home                                | `/`                                                                                                     |
| Sobre o NTC                         | `/quem-somos/`, `/equipamentos/`                                                                        |
| Laboratórios, dentro de Sobre o NTC | `/analise-termica/`, `/processamento-e-fabricacao/`, `/ensaios-mecanicos/`, `/ensaios-nao-destrutivos/` |
| Notícias                            | `/ultimas-noticias/`, `/eventos/`                                                                       |
| Serviços                            | `/caracterizacao-de-materiais/`, `/cursos/`, `/projeto-de-p-e-d/`                                       |
| Demais links                        | `/publicacoes/`, `/projetos/`, `/parceiros/`, `/contato/`                                               |

Os rótulos Sobre o NTC, Laboratórios, Notícias e Serviços são agrupadores sem página própria no menu original. Não inventar rotas homônimas para substituir destinos existentes.

### Conteúdo e recursos fora do menu

- Notícias, eventos e cursos históricos são artigos próprios. Há seis artigos distintos intitulados “Em breve!”, com slugs `/em-breve-5/`, `/em-breve-4/`, `/em-breve-3/`, `/em-breve-2/`, `/em-breve/` e `/1267/`.
- URLs históricas com grafia ou nomes pouco descritivos continuam válidas: `/lorem-04/`, `/lorem-05/`, `/lorem-01-2/`, `/lorem-02-2/`, `/lorem-03-2/`, `/mototudent-2016/` e `/novas-instalacaoes-ntc/`. Não corrigir slugs silenciosamente.
- Paginação foi observada em `/ultimas-noticias/page/2/` e no arquivo de autor. A primeira página de notícias não contém todo o histórico.
- Há categorias `compositos`, `eventos`, `ultimas-noticias` e `cursos`, arquivo `/author/ntc-adm/` e links para arquivos de data.
- A busca está presente no cabeçalho/áreas laterais/rodapé. Seu contrato, parâmetros, resultados e paginação devem ser testados na fase de migração.
- Comentários estão habilitados em parte dos artigos. `/novas-instalacaoes-ntc/` contém comentário publicado e formulário. Não excluir comentários nem migrar dados privados sem avaliação específica.
- [Publicações](https://www.ntc.eng.br/publicacoes/) contém 44 referências numeradas na extração consultada, incluindo anos de 2007 a 2019 e links para Lattes, Scopus e Web of Knowledge. Autores, títulos, veículos, volumes, páginas, datas e links precisam ser preservados integralmente; não substituir por exemplos.
- [Quem Somos](https://www.ntc.eng.br/quem-somos/) contém história, missão, visão, valores, coordenação e nomes agrupados por nível de formação. Há também 14 perfis `dt_team` no sitemap. A lista textual e os perfis precisam de conciliação, sem inferir equipe atual/ex-equipe pelo ano.
- [Projetos](https://www.ntc.eng.br/projetos/) contempla petróleo e gás, próteses ortopédicas, astrofísica, automobilismo, energia e aeronáutica, além de fornecedores em apoio técnico.
- [Parceiros](https://www.ntc.eng.br/parceiros/) mantém três categorias: indústrias, acadêmico e instituições. O total de entradas `dt_logos` não deve ser confundido automaticamente com o total de instituições únicas.

## Identidade e contatos

O telefone publicado é `(35) 3629-1948`; o e-mail é `ntc@ntc.eng.br`. O rodapé publica `Av. Benedito Pereira Santos, 1303`, `Bairro Pinheirinho`, `CEP: 37500-903`, `Itajubá - MG`. A página de contato usa a forma abreviada `Av. BPS, Pinheirinho, 1303 – Itajubá – MG`. Registrar as duas apresentações sem corrigir conteúdo institucional por conta própria.

Os ícones sociais do cabeçalho apontam para `/`; os do rodapé encontrados no HTML apontam para `#`. Isso não confirma perfis oficiais de Instagram ou LinkedIn. Não habilitar URLs presumidas. O número de telefone publicado também **não confirma WhatsApp**.

As marcas existentes foram identificadas em `logo_ntc-60.png` (cabeçalho), `logo_ntc-120-bca.png` (versão branca) e `logo_ntc-unifei.png` (rodapé). Não redesenhar nem alterar cores/proporções. A qualidade deve ser avaliada nas dimensões reais e comparada com originais institucionais a solicitar.

As fotografias locais provêm dos uploads do próprio NTC e são cópias binárias intactas. A origem pública é evidência de procedência; a autorização institucional de publicação e eventual crédito precisam ser confirmados antes da homologação pública.

## WordPress e integração

`robots.txt` anuncia o sitemap nativo. `/wp-json/` e os endpoints públicos de páginas, artigos e mídia responderam HTTP 200 na coleta direta. O HTML anuncia a Home como página WordPress de ID 630.

Foram observados assets do tema `ntc` com referências a The7, WPBakery (`js_composer`), Revolution Slider, Ultimate VC Addons, Contact Form 7 e ExactMetrics. Os namespaces incluem `wp/v2`, `contact-form-7/v1`, `the7/v1`, `wordfence/v1` e `wp-super-cache/v1`, entre outros. Isso comprova integração pública desses componentes, mas os parâmetros de versão de assets não substituem inventário administrativo nem permitem afirmar vulnerabilidades específicas.

Há duas famílias de formulários: Contact Form 7 na página Contato e formulários `dt-contact-form` nos laboratórios/serviços. A arquitetura headless precisa tratar ambas. Renderizar somente `content.rendered` não garante preservar sliders, widgets do tema, tipos de conteúdo personalizados, galerias, shortcodes ou envio.

## Limitações e próxima auditoria

O mecanismo de navegação web retornou inicialmente versões em manutenção para Análise Térmica/Equipamentos e falhou em REST/sitemap. A consulta HTTP direta confirmou endpoints ativos; não tratar resultados de cache como indisponibilidade atual. O acesso de rede do shell exigiu execução autorizada fora da restrição de rede, mantendo somente GET público.

Continuam pendentes: verificar cada uma das 83 URLs em detalhe; conciliar DOM com REST; catalogar arquivos e mídia órfã; inventariar metadados SEO/canonical e redirects; verificar integrações, destinatários e mensagens sem enviar produção; confirmar hospedagem e manutenção; obter exportação/backup autorizado; validar vínculos, perfis sociais, WhatsApp, direitos de mídia e conteúdos aparentemente de teste. Nenhuma dessas pendências está implicitamente resolvida pelo inventário público.
