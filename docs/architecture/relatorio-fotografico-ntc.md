# Atualização a partir do Relatório Fotográfico do NTC

## Fonte e escopo

Relatório Fotográfico do NTC, revisão 00, assinado em autoria pelo Prof. Dr. Antonio Carlos Ancelotti Junior (36 páginas, com registros de aquisições de 2026; não há data de emissão na capa). O relatório foi fornecido para a reformulação institucional. A autorização para publicação das imagens deve ser confirmada antes do lançamento oficial.

## Conciliação

| Local no relatório | Alteração no site |
| --- | --- |
| pp. 3–7 | História de criação em 2012, apoio da FINEP/FAPEMIG/CNPq, seis laboratórios físicos, área e localização do hangar, oito fotografias internas e externas |
| pp. 7–8 | Cinco registros PNIPE, diretório geral do CNPq e confirmação do LinkedIn institucional; LP3D sem registro PNIPE publicado |
| pp. 8–15 | LATReo: 19 itens |
| pp. 15–21 | LAMan: 17 itens |
| pp. 21–25 | LP3D: 9 itens |
| pp. 25–28 | LEMF: 8 itens |
| pp. 28–31 | LPCI: 6 itens |
| pp. 31–34 | LPCII: 8 itens |
| pp. 35–36 | Quatro itens de uso comum e nove softwares |

As quatro páginas técnicas anteriores continuam acessíveis; não correspondem, isoladamente, aos seis espaços físicos. As páginas novas são indexadas na busca local e aparecem na navegação e na Home. O catálogo anterior é preservado no acervo de dados para evitar reescrita de registros históricos; a página de equipamentos passa a renderizar o inventário recente.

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

## Importação de mídias antes do merge

O pacote de fotografias contém 92 arquivos WebP, manifesto SHA-256 e um importador Node.js. A integração GitHub desta sessão não transferiu os binários extraídos do PDF diretamente. Execute o importador na branch de atualização. Ele verifica todos os arquivos antes de copiar e não sobrescreve fotos diferentes. O teste de integração exige a presença das 92 imagens no manifesto e na pasta pública.

Os dados de origem estão em `web/src/data/report-infrastructure.json`. Fotos locais em `web/public/images/relatorio-ntc/`. A numeração dos arquivos identifica o objeto de imagem do PDF, sem relação com número patrimonial.

Antes da homologação, execute formatação, lint, TypeScript, Vitest, build, Playwright e auditoria de dependências.
