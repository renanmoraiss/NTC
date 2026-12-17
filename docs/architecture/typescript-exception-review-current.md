# TS04 — consolidação das exceções JavaScript (etapa 3)

Base: `81b0f9815899acb04c719b66038f2039b782118d`, árvore recursiva completa `d88f19d6fcc907bc696684c670fce247325c2db9`, não truncada. O inventário histórico permanece intacto. O [manifesto atualizado](typescript-exception-candidates-current.json) contém os 273 caminhos JavaScript, blobs, tamanhos, classificação, situação de revisão e núcleo associado quando aplicável.

| Medição | Caminhos |
| --- | ---: |
| TypeScript | 253 |
| JavaScript | 273 |
| Total | 526 |
| Novos JS desde a fotografia anterior (todos testes) | 9 |
| JS anteriores com blob alterado | 22 |
| Exceções aprovadas | 0 |

| Classificação | Caminhos |
| --- | ---: |
| `automation-candidate` | 19 |
| `composition-adapter-pending` | 7 |
| `framework-adapter-reviewed-pending` | 10 |
| `generated-map-pending` | 1 |
| `historical-pin-candidate` | 5 |
| `migration-cli-pending` | 12 |
| `migration-orchestrator-pending` | 2 |
| `migration-source-loader-pending` | 2 |
| `operational-proof-candidate` | 29 |
| `reexport-facade-pending` | 18 |
| `synthetic-proof-candidate` | 9 |
| `test-candidate` | 150 |
| `tool-config-candidate` | 9 |

## Revisão das fronteiras

Os três caminhos anteriormente classificados como logic-pending já delegam suas regras a módulos TypeScript; dois são reexports e um é carregador/composição. O carregador de schema também se tornou reexport. Dos 25 candidatos a fachadas/carregadores, 18 são exclusivamente reexports e sete têm composição/carregamento em JS. Os outros dez adaptadores prioritários foram revisados localmente nos commits anteriores e ainda exigem homologação com frameworks reais. Conferimos a existência dos 35 núcleos associados na árvore. Não se infere alcance ou ausência de duplicações globais por esta inspeção.

## Prioridade seguinte

1. Revisar os dois carregadores de fontes de migração, incluindo o hook temporário de team-history, e a extração repetida de taxonomia nos CLIs identity-plan, import-review e payload-contract; manter semântica do catálogo e fingerprints.
2. Revisar os cinco pins históricos sem alterá-los, o importMap com reprodução do gerador e os executores de provas/automação por caminho.
3. Executar os gates de topologia, compilação, formatação, Payload/Next/otplib, PostgreSQL e E2E na toolchain fixada. Confirmar seis jobs e sete artefatos e R01–R06.
4. Somente depois decidir individualmente a manutenção/retirada de fachadas e demais exceções. Nenhuma aprovação por extensão ou categoria.

## Evidência e limitações

A classificação anterior foi reaproveitada para os caminhos não inspecionados nesta rodada (testes, provas, automação, configurações e pins). As 25 fachadas/composições, dez adaptadores, 16 ferramentas de migração e um import map foram inspecionados por fonte/imports/responsabilidade; não foram executados. A conferência da árvore confirmou unicidade dos caminhos, existência de todos os núcleos associados e totais. A contagem de extensões não mede cobertura de tipos. Esta entrega é documental, não altera lógica de runtime, gates, banco, DNS ou deploy. Não houve testes de execução nem CI nesta rodada.
