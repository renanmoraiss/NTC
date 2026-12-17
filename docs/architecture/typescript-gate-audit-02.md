# TS04 — auditoria de topologia das fixtures (etapa 2)

Base: `e18d93bb8bfd78c89c3cfda52b122c27d1d5f3ff`, árvore não truncada `e5fb5d22ba21156647925e2a455fdc2c48c381d9`.

## Verificação

- 224 referências nas listas de cópia dos dois preparadores ativos, incluindo cópias internas e módulos de migração, conferidas contra a árvore Git e a lista de destino intermediário: nenhuma referência ausente. Este resultado não abrange cópias recursivas nem prova a resolução dos imports.
- Revisão pontual dos imports relativos da raiz de identidade, módulos administrativos, serviços Next, contratos de conteúdo e fachadas de migração. O teste anterior cobria apenas o subconjunto de migração.

## Gate acrescentado

`scripts/prepare-cms-fixture-topology.test.mjs` executa os dois preparadores reais em checkout temporário, sem reutilizar ou alterar a pasta .local do desenvolvedor. Usa o parser TypeScript já fixado no workspace web para extrair imports relativos literais, reexports, imports de tipos e imports dinâmicos literais. Confere caminhos de módulos na topologia copiada, entradas de testes e arquivos explícitos do typecheck Payload. Remove a área temporária ao finalizar. Nenhum preparador ativo ou pin histórico alterado.

O verificador mede existência de caminhos, não resolução integral do Node/Next/TypeScript. Não verifica imports calculados, aliases de pacotes, assets referenciados por URL, dependências externas, exports nomeados, execução de módulos ou permissões. O teste sintético reproduz cinco caminhos inválidos, incluindo saída da fixture, e distingue comentários e strings de imports reais.

## Resultado e limites

Teste sintético do verificador: 1/1 aprovado em Node 22.16.0 / TypeScript 5.8.3, Linux, blob `b8a46b27ec941f9217c5c8636c9f52b8d2591bbe`. O teste dos preparadores reais não foi executado localmente: Node 24.22.3 ou superior da linha 24 não está disponível e o checkout completo não pôde ser obtido devido a DNS. O novo gate está registrado para a toolchain fixada, sem substituir verificações anteriores. Não há homologação integral nem exceção JavaScript aprovada. Nenhuma alteração em banco, DNS ou deploy.
