# Migração de conteúdo para a nova versão NTC / UNIFEI

**Escopo desta entrega (16/11/2026):** incorporar à aplicação Next.js os conteúdos recuperados da versão institucional pública, sem depender de links de retorno para o WordPress, mantendo os fatos publicados em seus períodos originais. A atualização da informação vigente será feita em outra etapa, após validação da coordenação.

## Conteúdo integrado

| Origem                                        |             Quantidade | Destino na aplicação                                       | Situação                                                                                                                  |
| --------------------------------------------- | ---------------------: | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Páginas institucionais com texto capturado    |                     14 | Mesmos caminhos públicos no App Router                     | Texto, imagens e links internos renderizados no corpo; sem seção recolhida de “original”                                  |
| Notícias / publicações com conteúdo capturado |                     24 | Mesmos slugs; arquivos por categoria/autor/data            | Textos e imagens locais; navegação interna                                                                                |
| Perfis de integrantes                         |                     14 | `/dt_team/[slug]/`, diretórios `/dt_team_category/[slug]/` | Todos têm página própria, mas 7 biografias não puderam ser integralmente recuperadas; verificar dados com os responsáveis |
| Logomarcas presentes no conteúdo de Parceiros |                     17 | `/parceiros/`, `/dt_logos/[slug]/`                         | 17 imagens locais e classificação visual; 4 IDs históricos opacos redirecionam à relação completa de marcas               |
| Galeria institucional                         |                      1 | `/dt_gallery/quem-somos/`, categoria da galeria            | Galeria com fotografias do acervo local; validar eventual mídia adicional da origem                                       |
| Categorias dos registros personalizados       |                      6 | Rotas locais de equipe, logos e galeria                    | Listagem local funcional                                                                                                  |
| Formulários de solicitação capturados         | 6 nas páginas técnicas | Formulário local de preparação de e-mail                   | **Não há backend de entrega de mensagens**; abre aplicativo do visitante para confirmação do envio                        |
| Formulários de comentários antigos            |     Vários em notícias | Não reativados                                             | Não se deve fingir moderação, autenticação ou envio de comentários sem serviço próprio                                    |
| Página de teste WordPress (`/880-2/`)         |                      1 | Redireciona à Início                                       | Não exibe artefato de teste                                                                                               |
| Sitemap da origem                             |                83 URLs | 83 rotas previstas em verificador                          | Cobertura de rota **não equivale** a equivalência total de conteúdo                                                       |

## Conteúdo visual

- Foram reaproveitadas imagens oficiais previamente capturadas, preservando seus arquivos e nomes locais em `web/public/images/`.
- As 14 páginas institucionais possuem imagem contextualizada no início do conteúdo, com descrição alternativa e legenda.
- A página inicial apresenta um conjunto de fotografias técnicas com acesso aos respectivos laboratórios.
- As notícias utilizam imagens encontradas no próprio artigo, quando disponíveis; nenhum thumbnail foi fabricado para simular uma publicação.
- Parceiros e instalações são apresentados em galerias locais; logomarcas e vínculos de empresas são históricos até a confirmação institucional.
- Fotografias de equipamentos e instalações **não provam disponibilidade atual de um serviço**.

## Navegação e dependências removidas

- Removida a faixa `Prévia local · Conteúdo em validação. O envio de formulários ocorre no site oficial.`.
- Removidos botões/links de retorno à página antiga e a apresentação do conteúdo em caixas recolhíveis chamadas “site original”.
- Os links existentes nos artigos capturados que apontavam para páginas da antiga aplicação são remapeados para os caminhos internos conhecidos; os que não têm destino conhecido não são exibidos como links quebrados.
- Links legítimos a fontes de pesquisa externas (artigos, DOI, Lattes, universidades) foram mantidos quando não dependem do WordPress anterior.
- Os endereços de proveniência no inventário/JSON são **somente metadados internos**, nunca botões ou links para visitantes.

## Limites que permanecem

1. Sete perfis do diretório possuem apenas o nome e a classificação recuperados, porque não foi possível obter sua biografia completa em fonte pública acessível. A aplicação não inventa currículo ou vínculo.
2. Quatro identificadores de logotipos do WordPress não permitem correspondência documental segura com uma organização específica, embora os 17 logotipos do diretório estejam disponíveis. Essas rotas encaminham para a página de Parceiros.
3. Os formulários funcionam preparando um `mailto:`; a entrega não acontece automaticamente. Para envio pelo servidor, é necessário backend autorizado, antispam, consentimento e tratamento de privacidade.
4. Conteúdos internos não públicos (ex.: comentários e dados de submissões, arquivos privados, senhas) não fazem parte da captura nem desta entrega.
5. Antes do deploy: confirmar equipe, parcerias, disponibilidade dos equipamentos, licenças e autorizações de mídia, e executar testes completos.
6. A aplicação está configurada com `noindex`/`robots.txt` restritivo para não publicar prematuramente um site em validação. Esse controle deve ser revisado apenas na etapa de implantação autorizada.

## Revisão automatizada e validação no Windows

O verificador `npm.cmd run check:migration` confere quantidades, imagens locais, rotas dos tipos personalizados e ausência das mensagens antigas na interface. `npm.cmd run check` também executa esse verificador. A checagem de migração não substitui renderização visual nem `npm.cmd run build`.

```powershell
npm.cmd ci
npm.cmd run format
npm.cmd run check
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run dev
```

Execute os comandos na raiz `ntc-website`. O projeto exige Node 24 e npm 11. Para visualizar, abra `http://localhost:3000`. Para revisão mobile, confira menu, fotos, tabelas, cartões de notícia, perfis, galerias e formulário.

**Mudança de fase:** esta entrega foca na migração e na independência da aplicação, não na atualização definitiva das informações. As páginas de atualização 2026 já existentes no ZIP validado foram mantidas como estavam.
