# Exceção temporária e controlada — picomatch (CVE-2026-112366)

**Registro histórico:** exceção aprovada em 17/11/2026 via [PR #18](https://github.com/renanmoraiss/NTC-Website/pull/18). Após a auditoria limpa do [PR #57](https://github.com/renanmoraiss/NTC-Website/pull/57), a política deste PR remove a exceção, sem afirmar que houve patch de picomatch. As seções abaixo preservam o contexto da decisão original; não constituem autorização vigente.

- Identificador único: [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf), [CVE-2026-112366](https://nvd.nist.gov/vuln/detail/CVE-2026-112366).
- Data da análise: 17/11/2026. **Expiração obrigatória: 17/12/2026, 00:00 UTC.**
- Issue de rastreamento: [#17](https://github.com/renanmoraiss/NTC-Website/issues/17).
- Correção oficial: não identificada; o último release do projeto original nesta data é o `picomatch@4.0.7`, e as propostas de correção ainda não foram integradas. Não supor que um PR aberto ou fork não auditado seja patch oficial.

## Evidência e abrangência

O pipeline padrão começou a registrar **16 avisos altos** derivados do mesmo problema de ReDoS em `picomatch`. O lockfile fixa instâncias `2.3.2` e `4.0.7` em dependências transitivas de ferramentas de desenvolvimento (Vitest/Vite e ferramentas ESLint, entre outras). A versão `2.3.2` pode ser adequada contra avisos anteriores, **mas continua abrangida por este novo aviso**, que não publica versão corrigida.

A auditoria real de **produção** (`npm audit --omit=dev --audit-level=high`) indicou **zero vulnerabilidades conhecidas** no checkpoint da auditoria de 17/11/2026. Isto não elimina o risco na estação do desenvolvedor ou nos runners do CI, nem equivale a uma certificação de segurança.

**Cenário de ameaça:** um processo Node que compile padrões glob controlados por agente externo poderia sofrer negação de serviço por backtracking na regex. O frontend do NTC é de conteúdo local, sem endpoint público que aceite padrões glob arbitrários, e essas instâncias aparecem como `dev: true` no lockfile; **exposição remota direta não foi identificada neste escopo**. Ainda assim existe risco residual durante builds, lint, testes e automações se passarem a consumir padrões não confiáveis.

## Tratamento temporário integrado

O mantenedor aprovou explicitamente, em 17/11/2026, o aceite **temporário** do risco residual descrito acima, limitado a este contexto. A integração do PR #18 não declara a dependência segura e não autoriza deploy.

A auditoria do CI continua obrigatória, mas usa `npm run audit:policy`:

1. Executa `npm audit --json --omit=dev` e **bloqueia qualquer achado de produção**.
2. Executa `npm audit --json` **sem omitir dependências de desenvolvimento**.
3. Só permite o **aviso primário exato** `GHSA-fc5q-39xc-vjpf` e sua cadeia de metavulnerabilidades propagadas na lista fixa de **até 16 pacotes**.
4. Confere a cadeia de referência dos avisos até `picomatch` e uma lista fixa de **19 caminhos/versões de instalação previamente auditados** no lockfile. Rejeita outros advisories, nomes novos, caminhos ou versões alterados (mesmo que continuem `dev: true`), relatórios e contagens de severidade inconsistentes, e falhas do registry npm.
5. Em **17/12/2026** a exceção expira e bloqueia o CI automaticamente se a vulnerabilidade persistir, exigindo uma nova revisão e decisão explícita.
6. Quando a dependência corrigida for lançada, a atualização deve remover esta exceção e **restaurar o comando padrão `npm audit --audit-level=high`**. A issue #17 só deve ser encerrada após essa evidência.

**Defesa contra alterações silenciosas:** enquanto a exceção estiver vigente, uma atualização transitiva que troque caminho ou versão de um dos nós afetados deve falhar até que a alteração receba nova revisão técnica, com testes e decisão expressa. O mecanismo também rejeita inconsistências entre a contagem geral e os detalhes por severidade do `npm audit`. Não interpretar a aprovação desse gate como correção do pacote ou garantia de ausência de outras vulnerabilidades.

O script imprime um aviso chamativo sempre que a exceção é aplicada e não usa `--force`, `--legacy-peer-deps`, fork de origem desconhecida, mutação de `node_modules` ou substituição silenciosa do npm audit.

## Controles compensatórios e restrições

- Manter padrões glob das ferramentas de CI provenientes apenas de arquivos de configuração e do próprio repositório revisado. Não processar globs vindos de dados de usuários, parâmetros HTTP, arquivos carregados ou entradas externas.
- Manter o lockfile revisado, `npm ci` no CI, revisão obrigatória de Pull Requests e dependências de produção separadas.
- Não publicar, fazer deploy, habilitar serviços de formulários automáticos ou remover o `noindex` em consequência desta exceção.
- Manter os testes e o bloqueio por novos riscos em Linux e Windows; revisar semanalmente o upstream.
- Não prolongar a validade sem documento novo com evidência, data, aprovador e justificativa. A opção mais conservadora é manter o PR #16 sem merge até patch oficial.

## Registro de aprovação

**Aprovação concedida em 17/11/2026 pelo mantenedor**, restrita ao PR #18 e à aceitação do risco residual até 17/12/2026, 00:00 UTC. A integração foi realizada por squash merge no commit [`be0897b3`](https://github.com/renanmoraiss/NTC-Website/commit/be0897b3590168de9ce734feafa0eea7eb30f8a7). [Validação do commit original](https://github.com/renanmoraiss/NTC-Website/actions/runs/44152780172): Linux e Windows aprovados. A execução pós-merge na `main` pode ser conferida [neste workflow](https://github.com/renanmoraiss/NTC-Website/actions/runs/44164352535).

O aceite está registrado na [issue #17](https://github.com/renanmoraiss/NTC-Website/issues/17), que **permanece aberta** até haver patch oficial e a remoção da exceção. **PR #16 permanece aberto em Draft**, sem autorização de merge. Esta decisão não autoriza produção, reabertura de PRs ou extensão automática da exceção.

Plano de reversão: reverter somente a alteração do workflow para `npm audit --audit-level=high`, remover o script de exceção e seus testes, mantendo a correção de acessibilidade no PR #16 para avaliação separada. O padrão anterior volta a bloquear caso o advisory persista.
