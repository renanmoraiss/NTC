# Auditoria de segurança incremental — NTC-Website (17/11/2026)

**Escopo:** revisão estática da branch `main` após o PR #19 e fortalecimento isolado de CI neste PR. Não houve pentest, varredura externa autenticada, acesso ao WordPress, uso de dados pessoais reais ou publicação. `npm audit` e E2E só contam como aprovados quando o GitHub Actions concluir no commit final.

## Critério de prioridade

| Superfície                     | Evidência observada                                                                                                                                                | Classificação                    | Encaminhamento                                                                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supply chain do GitHub Actions | `checkout@v4`, `setup-node@v4` e `upload-artifact@v4` estavam referenciados por tags móveis e antigas                                                              | Corrigir antes de novas features | Atualizar para releases oficiais em Node 24 fixadas por SHA de commit; desabilitar persistência de token; criar regressão que bloqueia refs não revisadas           |
| Permissões de automação        | O workflow já declarava `permissions: contents: read`                                                                                                              | Controle existente               | Manter somente leitura e testar regressões; não usar `pull_request_target` ou `workflow_run` para executar código não confiável                                     |
| Dependências npm               | O aviso `GHSA-fc5q-39xc-vjpf` de `picomatch` não tinha versão oficialmente corrigida na análise de 17/11; 16 achados transitivos dev são acompanhados na issue #17 | Risco residual conhecido         | Manter exceção exata, expirável em 17/12/2026, com auditoria completa e de produção. Não afirmar que o pacote está corrigido nem usar `npm audit fix --force`       |
| HTML e navegação               | O conteúdo histórico é filtrado por tags/atributos explícitos e renderizado sem `dangerouslySetInnerHTML`; links têm protocolo validado                            | Controle existente               | Conservar testes, escapar os dados e revisar qualquer mudança no importador/renderer                                                                                |
| CSP e cabeçalhos               | Nonce por resposta; `strict-dynamic`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `X-Frame-Options`, `nosniff`, `noindex`                    | Controle existente               | Ampliar asserções E2E para impedir regressão de headers, cache e políticas                                                                                          |
| Formulários                    | A interface somente prepara `mailto:`, sem armazenamento/envio para backend                                                                                        | Escopo atual limitado            | Antes de envio real, desenhar validação no servidor, antispam, limite de taxa, proteção de dados e testes com destino homologado                                    |
| Publicação e governança        | Não há deploy automático; preview não indexável                                                                                                                    | Bloqueio intencional             | Não remover `noindex`, publicar ou acessar administração sem autorização institucional. Definir backup, rollback, secrets, revisão e branch rules antes de produção |

## Alterações deste PR

- GitHub Actions: uso de versões oficiais de Node 24, com **SHAs imutáveis** correspondentes a `actions/checkout@v7.0.1`, `actions/setup-node@v7.1.0` e `actions/upload-artifact@v7.0.2`.
- `actions/checkout` configurado com `persist-credentials: false`. O `GITHUB_TOKEN` já é restrito a `contents: read`.
- Testes de política para rejeitar tags móveis, actions desconhecidas, permissões de escrita, checkout com persistência de credenciais e triggers privilegiados.
- Testes Playwright ampliados para `nosniff`, política de referência, permissões de APIs, cache e diretivas de CSP.

## Pendências não resolvidas por este PR

1. **Issue #17:** correção oficial do `picomatch`, atualização segura do lockfile e remoção posterior da exceção. Expiração permanece em 17/12/2026.
2. **PR #16:** continua em Draft, sem autorização de merge. O presente PR não integra seu código de acessibilidade.
3. **Configurações do repositório:** revisar proteção de `main` em *Settings → Rules → Rulesets* (ou *Branches*, conforme interface), exigindo PR, revisões, checks Linux/Windows e impedindo force-push e exclusão. Verificar disponibilidade das opções conforme o plano do GitHub.
4. **Segurança de produção:** a aprovação do CI não substitui pentest proporcional ao escopo, revisão de infraestrutura, proteção de dados e aceite institucional. O projeto ainda não deve ser publicado.
5. **Novas integrações:** qualquer backend, upload, CMS dinâmico ou envio de e-mail exige nova análise de abuso, autenticação/autorização, logs sem PII e limites de requisições antes de habilitar dados reais.

## Evidência de origem das actions

Releases oficiais consultados no GitHub em 17/11/2026, com tag/commit conferidos:
- `actions/checkout@v7.0.1` — `3d3c42e5aac5ba805825da76410c181273ba90b1`.
- `actions/setup-node@v7.1.0` — `949feb2413d6458794dcd2491c4babbbce0c15c1`.
- `actions/upload-artifact@v7.0.2` — `cf430e030ddbb5b0abf93d22962f4752f3646cd9`.

**Critério para aceitar este PR:** lint, formatação, TypeScript, testes unitários, proteção de segredos, auditoria npm controlada, build e Playwright aprovados em Linux e Windows no último commit, seguidos de revisão humana do diff. Não realizar merge nem deploy sem aprovação do mantenedor.
