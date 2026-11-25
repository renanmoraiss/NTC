# Atualização a partir do Relatório Fotográfico do NTC

## Fonte e escopo

Relatório Fotográfico do NTC, revisão 00, assinado em autoria pelo Prof. Dr. Antonio Carlos Ancelotti Junior (36 páginas, com registros de aquisições de 2026; não há data de emissão na capa). O relatório foi fornecido para a reformulação institucional. A autorização para publicação das imagens deve ser confirmada antes do lançamento oficial.

## Conciliação

| Local no relatório | Alteração no site                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| pp. 3–7            | História de criação em 2012, apoio da FINEP/FAPEMIG/CNPq, seis laboratórios físicos, área e localização do hangar, uma fotografia externa selecionada |
| pp. 7–8            | Cinco registros PNIPE, diretório geral do CNPq e confirmação do LinkedIn institucional; LP3D sem registro PNIPE publicado                             |
| pp. 8–15           | LATReo: 19 itens                                                                                                                                      |
| pp. 15–21          | LAMan: 17 itens                                                                                                                                       |
| pp. 21–25          | LP3D: 9 itens                                                                                                                                         |
| pp. 25–28          | LEMF: 8 itens                                                                                                                                         |
| pp. 28–31          | LPCI: 6 itens                                                                                                                                         |
| pp. 31–34          | LPCII: 8 itens                                                                                                                                        |
| pp. 35–36          | Quatro itens de uso comum e nove softwares                                                                                                            |

As quatro páginas técnicas anteriores continuam acessíveis; não correspondem, isoladamente, aos seis espaços físicos. As seis páginas novas são indexadas na busca local e aparecem na navegação e na página de equipamentos. O catálogo anterior é preservado no acervo de dados para evitar reescrita de registros históricos; a página de equipamentos passa a renderizar o inventário recente.

## Divergências e limitações

- O centro de usinagem OKAMURA OKM650 tem aquisição registrada em 2025 no relatório fotográfico e operação registrada em 2026 no relatório de acompanhamento. São fatos distintos.
- O inventário não confirma calibração, disponibilidade operacional nem acreditação. A documentação anterior de modernização permanece válida no contexto de sua data, inclusive referências ao scanner 3D não listado no novo inventário.
- TGA, FTIR, MEV e outros métodos descritos nas páginas técnicas não foram removidos apenas por ausência no relatório fotográfico. Não constituem confirmação de serviço disponível.
- LAMan item 14: o relatório atribui ao moinho os mesmos dados Schulz/FB13 da furadeira do item 15. Marca e modelo do moinho ficam pendentes de confirmação.
- LPCI: a câmara salt spray é registrada como equipamento emprestado.
- Campos em branco não foram preenchidos por inferência. Os nomes de modelo e fornecedor não foram validados com fabricantes; grafias incomuns devem ser conferidas pelo NTC.
- O relatório não contém uma nova relação nominal de integrantes, currículos, notícias ou publicações. Esses conteúdos permanecem intactos.
- A captura de mapa da página 4 é de terceiro e não foi incorporada; logotipos e elementos gráficos de cabeçalho também não são novas fotos.
- As 92 imagens extraídas têm resolução original limitada (até 352 pixels de largura entre as fotos institucionais). Não ampliar artificialmente nem substituir fotos de eventos históricos.
- O banner principal de alta resolução foi preservado para não degradar a apresentação.

## Curadoria e importação de mídias

O inventário completo permanece como referência de dados, mas a interface pública apresenta apenas três frentes e até quatro recursos por laboratório. Não publica anos, marcas em campos separados, patrimônio, instalações elétricas ou contagens de equipamentos. A página de equipamentos mostra uma síntese e a lista de softwares sem detalhamento de licenças. A Home preserva a apresentação visual anterior das quatro áreas técnicas, com fotografias originais. A seção de infraestrutura e qualidade utiliza texto atemporal, sem ligação com páginas de atualizações temporárias.

Foram selecionadas oito imagens do relatório (uma externa, uma por laboratório e uma adicional da célula robótica do LP3D). A seleção privilegia vistas amplas; imagens pequenas ou redundantes de equipamentos foram descartadas da apresentação. As imagens escolhidas continuam com resolução limitada de 302 × 226 a 352 × 264 pixels, por isso aparecem somente em dimensões compactas, nunca como banners. As imagens institucionais anteriores de grande formato foram preservadas.

O pacote reduzido contém oito arquivos WebP e um importador de integridade. Os arquivos binários ainda precisam ser importados localmente; até então, a interface funciona sem fotos novas, sem imagens quebradas. Os testes verificam a coerência com o manifesto para fotos presentes, sem exigir as outras 84 imagens.

Os dados de origem estão em `web/src/data/report-infrastructure.json`. A seleção pública está em `web/src/lib/laboratory-presentation.ts`. Antes do merge, execute formatação, lint, TypeScript, Vitest, build, Playwright e auditoria de dependências.
