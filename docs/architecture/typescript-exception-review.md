# TS04 — revisão de exceções e bloqueantes

Base: commit `b9b05b43a83351ec34df5363c6f7b90299a4cf48`, árvore completa e não truncada `ecee880d85ca15bd720db598b828a722c9e83a4d`. O [inventário inicial](typescript-inventory.json) e a [fotografia intermediária](typescript-inventory-current.json) permanecem históricos. O [manifesto de revisão](typescript-exception-candidates.json) registra cada caminho JavaScript desta base, blob, tamanho, classificação candidata e motivo. As categorias foram definidas por caminho, função aparente e revisões anteriores; não são prova de alcance ou homologação individual.

| Medição | Caminhos |
| --- | ---: |
| Total JS/TS | 509 |
| TypeScript | 245 |
| JavaScript | 264 |
| Exceções homologadas | 0 |

| Classificação candidata | Caminhos |
| --- | ---: |
| `automation-candidate` | 19 |
| `compatibility-candidate` | 21 |
| `framework-adapter-pending` | 11 |
| `generated-map-pending` | 1 |
| `historical-pin-candidate` | 5 |
| `logic-pending` | 3 |
| `migration-tool-pending` | 16 |
| `operational-proof-candidate` | 29 |
| `synthetic-proof-candidate` | 9 |
| `test-candidate` | 141 |
| `tool-config-candidate` | 9 |

## Critérios de encerramento

- Fachadas: conferir implementação única, imports reais e ausência de regras de domínio duplicadas.
- Adaptadores: comprovar compatibilidade com os tipos oficiais e execução na versão fixada de Payload/Next/otplib; tipar a fronteira onde possível.
- Testes, automação, configurações e provas: justificar por caminho, preservar os gates e demonstrar alcance; não conceder exceção global por extensão ou nome.
- Import map: comprovar geração reproduzível ou converter se for fonte manual.
- Provas históricas: preservar pins, SQL e evidências; não remover verificações para reutilizar em checkout diferente.

## Bloqueantes concretos

1. `adoption-import-evidence.mjs` é consumido pela prova integrada de proveniência. Tipar o verificador mantendo projeção, classificação, fingerprints e `authorized:false`.
2. `draft-compatibility.mjs` e `owner-assignment-review.mjs` contêm regras de revisão; tipar e validar sem conceder importação ou autoria.
3. Revisar adaptadores de sessão/bootstrap/HTTP, composição de conteúdo e configuração administrativa com o framework real, inclusive as provas de conformidade estática. Os núcleos isolados não substituem esses gates.
4. Revisar os preparadores ativos e as ferramentas de migração; manter preparadores históricos pinados. Não declarar as provas sintéticas equivalentes a importação real.
5. Executar formatação fixada, typecheck integral, provas reais PostgreSQL/Payload, Linux/Windows, E2E e seis jobs/sete artefatos exigidos; reavaliar R01–R06 antes do encerramento.

## Correção de regressão nesta entrega

A montagem temporária de `experiments/cms-admin/collection-presentation.test.mjs` copiava `content-model.mjs` sem `content-model-core.mts`. A inclusão deste arquivo mantém a montagem real e não altera as asserções. Reproduzido em Node 22.16.0 com os sete arquivos de dependência de blobs conferidos: antes 2/3, após 3/3. O teste de apresentação continua exercitando as onze coleções e as permissões fechadas; não é teste de renderização ou de conexão com Payload. A toolchain fixada, CI e formatação continuam pendentes.

Nenhuma exceção aprovada, nenhum gate removido, nenhum schema, deploy ou DNS alterado. O manifesto descreve a base anterior à correção, de modo que o blob do teste corrigido é deliberadamente o da base. Os totais de caminhos não são cobertura TypeScript.
