# Auditoria continuada de migração — 17/11/2026

## Escopo e referência

Revisão da migração institucional NTC/UNIFEI a partir da `main` após o PR #10, commit `1fba798108b12ddd00927ba178255b9f6fe05c23`. O inventário de referência é a captura pública versionada em `docs/inventory/sitemaps.json`, não uma coleta nova nem uma exportação administrativa do WordPress.

Esta auditoria **não representa publicação, homologação institucional ou equivalência editorial integral**.

## Evidência automatizada

A branch `test/audit-83-routes-migration-2026` acrescenta um cenário Playwright que percorre as **83 URLs históricas** e, para cada uma:

- Faz uma requisição HTTP à aplicação local de testes e verifica a resposta final 200.
- Confirma que não houve navegação para outra origem.
- Confere o caminho final correspondente ao URL histórico.
- Exige título `h1` e conteúdo no elemento `main`.
- Aceita apenas as exceções documentadas: `/880-2/` redireciona à Home; quatro identificadores de logomarca sem atribuição documentada redirecionam ao diretório de Parceiros.

A verificação `check:migration`, anteriormente disponível de modo separado, também passou a ser exigida no `npm run check`.

**Resultado do CI na branch (commit `d20a44789c7a95842f55db83a39ba39f272b9e41`):**

- [Execução do PR #11](https://github.com/renanmoraiss/NTC-Website/actions/runs/44043632187): jobs Linux e Windows concluídos com sucesso.
- Linux: **41/41 testes Playwright** e **29/29 testes unitários/de integração**, lint, Prettier, TypeScript, build, auditoria de dependências e checagens de segurança/cobertura aprovadas.
- Windows: **41/41 testes Playwright**, **5/5 repetições adicionais de Parceiros**, 29/29 testes unitários/de integração, lint, Prettier, TypeScript e build aprovados.
- Verificador estático de migração: 38 conteúdos textuais, 38 caminhos especiais, 83 URLs inventariadas, 115 referências distintas de imagens locais e 220 referências de links da origem analisadas; **zero problemas estáticos reportados**.

**Interpretação:** o resultado comprova a disponibilidade e a estrutura HTML básica dos 83 destinos no servidor testado, não a igualdade integral dos textos, a correção editorial, a veracidade de informações atuais, o funcionamento de cada interação ou a completude da mídia histórica.

## Inspeção visual preliminar

Foram examinadas oito capturas de corpo inteiro geradas pelo CI da `main` após o PR #10, contemplando Home, Quem Somos, Equipamentos e Publicações em larguras de **1440 px e 390 px**. As seções iniciais inspecionadas não apresentaram bloqueio visual evidente. Os testes automatizados também cobrem rolagem horizontal em oito larguras e verificações de acessibilidade em páginas representativas.

Origem: [GitHub Actions da main](https://github.com/renanmoraiss/NTC-Website/actions/runs/44016016375), artefato `browser-evidence`. Capturas e relatórios de CI possuem prazo de retenção, portanto não substituem uma referência visual versionada e aprovada.

**Limitação:** ainda não foi fornecida uma baseline V3.1 homologada para comparação, não foram revistos visualmente todos os 83 destinos e não houve validação humana completa de teclado, leitor de tela, zoom, contraste e experiência de uso.

## Pendências que permanecem abertas

1. **Conteúdo institucional:** confirmar com a coordenação informações vigentes de equipe, laboratório, equipamentos, serviços, parcerias e políticas antes de divulgar como atuais.
2. **Perfis históricos:** existem 14 perfis. O relatório de migração identifica sete biografias incompletas; no modelo atual, quatro registros não têm texto individual. Não preencher lacunas por inferência.
3. **Marcas e mídia:** quatro slugs históricos de parceiros não têm atribuição documental segura. Confirmar correspondência, autorização de uso de marcas, fotografias e eventuais créditos.
4. **Formulários:** a versão anterior tinha sete fluxos de contato/orçamento com requisitos diferentes; a implementação atual prepara mensagens `mailto:` e **não comprova envio pelo servidor**. Definir fluxo, destinatários, privacidade, antispam e testes de homologação antes de habilitar recebimento real.
5. **Funcionalidades anteriores:** avaliar preservação de pesquisa/busca, comentários históricos e detalhes de arquivos/paginação além da simples resposta das rotas. Não transportar dados privados de comentários.
6. **Publicação e SEO:** `noindex`, `X-Robots-Tag`, bloqueio em `robots.txt` e CSP são deliberados nesta fase. Nenhuma alteração de DNS ou deploy é autorizada; domínio, hospedagem, rollback e indexação dependem de decisão específica.
7. **Dependências:** a base recebeu avisos de depreciação do ESLint 9 no Windows. Planejar a atualização em PR separado e compatível com Node 24 e os testes existentes.

## Sequência recomendada

- Revisar visualmente todas as páginas críticas contra a referência homologada, quando fornecida.
- Conciliar informações históricas com fontes e aprovação institucional, com rastreabilidade dos ajustes.
- Especificar contratos e testes dos formulários por tipo de serviço antes de qualquer backend real.
- Completar os testes de interações legadas relevantes e a revisão de acessibilidade manual.
- Preparar plano de homologação, publicação e reversão apenas quando houver responsáveis, infraestrutura e autorização.

Este relatório complementa `docs/pendencias.md`, `docs/MIGRACAO-LOCAL-2026.md` e os inventários da coleta de 12/11/2026. Não altera conteúdo editorial, políticas operacionais ou arquivos de produção.
