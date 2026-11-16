# Decisões de dependências — 12/11/2026

Versões diretas fixadas; instalação reproduzível com lockfile e `npm ci`. Node 24 LTS. Next 16.4.6 e React 19.3.1 consultados em documentação oficial e registro npm; escolha sem recursos experimentais necessários.

## Minimatch na ferramenta de lint

A primeira auditoria npm identificou sete alertas moderados propagados da mesma dependência `minimatch` na cadeia de `@typescript-eslint/typescript-estree`. `npm audit fix` não alterou o conjunto: a versão do parser disponível (8.72.2) ainda solicita `^10.2.2`, enquanto a correção publicada é 11.0.1.

Aplicado override **apenas nesse ramo** para minimatch 11.0.1, compatível com Node 24. Não foi usado `--force`, nem atualizada arbitrariamente toda a árvore. O override cruza a versão principal transitiva e precisa ser revalidado com lint, typecheck e testes. Remover quando o parser adotar uma faixa corrigida. A dependência pertence às ferramentas de desenvolvimento e não recebe entradas dos visitantes neste frontend.

Fonte: [advisory GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), consultado em 12/11/2026. Resultados finais no relatório de validação; a escolha de uma versão corrigida não é, isoladamente, comprovação de ausência de vulnerabilidades.

## Compatibilidade do ESLint

ESLint 9.39.5 é compatível com os peers de `eslint-plugin-react` 7.37.5 usados pelo preset Next. O npm informa fim de suporte dessa linha; ESLint 10 não está na faixa declarada desse plugin. Não ignorar peers ou usar `--legacy-peer-deps` para esconder a incompatibilidade. A atualização coordenada do preset/plugins/linter é pendência de manutenção antes de produção. Esse risco não é exposto como função pública do site, mas permanece registrado e acompanhado pelo Dependabot.
