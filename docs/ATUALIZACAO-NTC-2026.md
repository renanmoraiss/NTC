> **Registro da rodada anterior:** este relatório descreve o estado antes da migração integrada. Para o estado mais recente consulte [MIGRACAO-LOCAL-2026.md](MIGRACAO-LOCAL-2026.md).

# Revisão NTC / UNIFEI — conteúdo e rotas (16/11/2026)

**Natureza:** prévia editorial e técnica. As alterações foram realizadas apenas sobre uma cópia local do ZIP fornecido; nada foi publicado no domínio oficial, nem mesclado ao GitHub. O site continua `noindex` enquanto não for homologado.

## O que foi realizado

1. Mantidas as 14 páginas institucionais já capturadas, os 24 posts originais, a Home e o Contato. Cada uma das 14 páginas agora possui uma abertura editorial revisada, separada do conteúdo antigo; o texto e as imagens do WordPress permanecem disponíveis numa seção de acervo histórico expansível, sem serem apresentados como atualizados.
2. Inseridas quatro novas páginas institucionais: `/gestao-da-qualidade/`, `/como-solicitar-servicos/`, `/modernizacao-2026/` e `/acervo-historico/`.
3. Corrigida a listagem de notícias para não misturar os seis anúncios antigos “Em breve!” da seção de cursos; mantidos todos os 24 posts antigos em `/acervo-historico/`.
4. Criadas rotas locais para quatro categorias, arquivos de autor, páginas de arquivo por data, paginação histórica, 17 registros de marcas, 14 perfis, uma galeria e seis categorias de tipos personalizados. Estes registros personalizados receberam páginas de referência e **não** uma migração integral do conteúdo: exigem revisão/autorização antes da publicação.
5. Mantida e identificada a rota `/880-2/`, publicada como “teste” no sitemap original, sem promovê-la ao menu.
6. Links conhecidos para categorias, autores, datas, paginação e tipos personalizados do WordPress antigo passaram a utilizar rotas locais onde aplicável.
7. Preservado o visual e a arquitetura Next.js já existentes, sem alterar os originais das imagens; adicionadas entradas de menu, links no rodapé e destaque editorial na Home.
8. Mantidos os formulários **sem envio local**, com direcionamento explícito ao site oficial: implementar envio envolve destinatários, consentimento, privacidade, spam e homologação próprios.

## Relação das 10 fontes encaminhadas

| Arquivo                                                              | Uso editorial                                                                                | Divulgação integral?                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Manual de Operações NTC (14 slides, imagens)                         | Fluxo Cliente–NTC–FUPAI e quatro fases; resumo em `como-solicitar-servicos`                  | Não, manual interno                          |
| Relatório de Monitoramento de Metas (7 páginas)                      | Projeto APQ00853-25, equipamentos, contexto de 2025–2026; texto de divulgação da resposta 18 | Não, há informações administrativas internas |
| Organização da documentação para credenciamento (.pdf)               | Procedimentos, sistema da qualidade, relatórios técnicos e distinção de laudos               | Não, checklist de gestão                     |
| Organização da documentação para credenciamento (.docx)              | Versão editável correlacionada ao PDF                                                        | Não                                          |
| Política de imparcialidade e confidencialidade (.pdf)                | Resumo dos compromissos públicos                                                             | Depende de autorização da coordenação        |
| Política de imparcialidade e confidencialidade (.docx)               | Versão editável correlacionada ao PDF                                                        | Depende de autorização                       |
| Política da Qualidade (.pdf)                                         | Resumo do sistema de gestão                                                                  | Depende de autorização                       |
| Política da Qualidade (.docx)                                        | Versão editável correlacionada ao PDF                                                        | Depende de autorização                       |
| Detalhamento Sequencial do Processo de Prestação de Serviços (.docx) | Quatro etapas do fluxo de atendimento                                                        | Não, documento interno                       |
| Detalhamento Sequencial do Processo de Contratação (.docx)           | Checklist extenso e processo de relatório técnico                                            | Não, documento interno                       |

## O que foi confrontado com o WordPress original

O levantamento anterior registra **83 URLs no sitemap**, distribuídas em: 24 posts, 17 páginas (incluindo a Home, Contato e a página de teste), 17 logomarcas, 14 perfis de equipe, 1 galeria e 10 páginas de categorias. A versão fornecida continha 38 registros textuais locais (14 páginas e 24 posts), com Home e Contato implementados separadamente. A cópia revista contempla **rotas correspondentes a todos os 83 endereços declarados**, mas ainda não conteúdo integral de cada item customizado e nem todas as funcionalidades do WordPress.

### Matriz das páginas institucionais

| Página original             | Atualização da cópia                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| Início                      | Destaque documentado do projeto de 2025–2026, links para páginas novas                        |
| Quem Somos                  | Apresentação, coordenação verificada, equipe antiga marcada como histórica                    |
| Equipamentos                | CNC 4 eixos, digitalização 3D, medidora Mitutoyo ainda dependente de capacitação              |
| Análise Térmica             | Técnicas históricas qualificadas como sujeitas à disponibilidade                              |
| Processamento e Fabricação  | Processos históricos e capacidade de usinagem documentada                                     |
| Ensaios Mecânicos           | Categorias de ensaio e registro de amostras/relatórios                                        |
| Ensaios Não Destrutivos     | Técnicas históricas sob consulta                                                              |
| Caracterização de Materiais | Áreas, escopo sob consulta, relatórios técnicos sem chamar de “laudos”                        |
| Cursos                      | Não apresenta anúncios “Em breve!” de 2017 como programação atual                             |
| P&D                         | Projeto de consolidação e frentes de pesquisa                                                 |
| Publicações                 | Lista antiga como acervo até 2019; novas publicações dependem de validação de autoria/vínculo |
| Projetos                    | Projeto APQ00853-25; histórico de projetos não tratado como contrato atual                    |
| Parceiros                   | Vínculos passados diferenciados de vínculo vigente                                            |
| Notícias                    | Resumo da modernização; acervo histórico filtrado                                             |
| Eventos                     | Histórico preservado, sem divulgar agenda inexistente                                         |
| Contato                     | Informações preservadas e link para novo fluxo de atendimento                                 |

## Pontos que **não** devem ser publicados sem aval

- **Acreditação:** o projeto de adequação à ABNT NBR ISO/IEC 17025:2017 estava em andamento no período do relatório. Não afirmar “acreditado pelo Inmetro”, “certificado” ou “laboratório acreditado” sem comprovação oficial posterior.
- **Equipe:** os nomes do WordPress são históricos; confirmar situação atual, cargos e uso de fotografias. O cargo de Professor Associado de Antonio Carlos Ancelotti Junior foi conferido pelo perfil institucional da UNIFEI (https://gemec.unifei.edu.br/membro/antonio-carlos-ancelotti-junior/).
- **Equipamentos:** o centro CNC estava operacional, mas o serviço de metrologia da máquina de medição por coordenadas ainda dependia de capacitação. Confirmar oferta, calibração e competências atuais.
- **Fundações:** a **FUPAI** aparece no fluxo de contratação e faturamento; a **FAPEPE** é gestora do projeto de fomento no relatório. Não misturar seus papéis nem substituir dados contratuais sem revisão.
- **Documentos da qualidade:** as cópias de 18/10/2026 possuem campos de assinatura; confirmar se foram aprovadas e se podem ser divulgadas integralmente.
- **Publicidade de resultados/empresas:** evitar listar clientes, contratos, relatórios, fotografias de ensaios e valores sem autorização expressa.
- **Páginas legadas de perfis, marcas e galerias:** sua rota foi preservada, mas o corpo integral desses itens ainda não foi validado/importado. Não considerar essa lacuna resolvida.
- **Contato e formulários:** verificar telefone, e-mail, endereços, destinos de formulário, legislação aplicável e redes sociais antes do deploy.
- **Publicações pós-2019:** nenhuma foi incorporada automaticamente sem comprovação de vínculo com o NTC; obter lista científica aprovada.

## Verificações executadas e faltantes

- A estrutura de arquivos foi conferida, os arquivos TypeScript/TSX foram analisados por parser local sem erros de sintaxe e os 83 caminhos do sitemap foram correspondidos às rotas previstas.
- Os testes existentes foram ajustados para distinguir destinos originais de páginas novas; foi acrescentado `web/tests/integration/editorial-2026.test.ts`.
- **Não foi possível executar `npm ci`, build, lint, teste unitário ou Playwright neste ambiente**: o repositório exige Node 24 e npm 11 e a tentativa de instalação das dependências não concluiu. Executar os comandos abaixo no Windows, com Node 24 e npm 11, antes de usar em produção.

```powershell
# entre na pasta descompactada do projeto
Set-Location -LiteralPath '.\ntc-website'
npm.cmd ci
npm.cmd run format
npm.cmd run check
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run dev
```

Acesse `http://127.0.0.1:3000` e revise todas as páginas no desktop e no celular. **Não publique e não faça merge antes da homologação do professor.**
