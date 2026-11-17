# Auditoria de segurança incremental — NTC-Website (17/11/2026)

**Escopo:** revisão estática da branch `main` após o PR #19 e fortalecimento isolado de CI neste PR. Não houve pentest, varredura externa autenticada, acesso ao WordPress, uso de dados pessoais reais ou publicação. `npm audit` e E2E só contam como aprovados quando o GitHub Actions concluir no commit final.

## Critério de prioridade

- **Cadeia de execução do GitHub Actions — corrigir antes de novas features:** o workflow utilizava `checkout@v4`, `setup-node@v4` e `upload-artifact@v4` por tags móveis. Este PR fixa versões oficiais Node 24 por SHA de commit, desabilita a persistência do token e testa regressões.
- **Permissões da automação — controle existente:** o `GITHUB_TOKEN` já estava limitado a `contents: read`. Manter somente leitura; não executar código não confiável por `pull_request_target` ou `workflow_run`.
- **Dependências npm — risco residual conhecido:** o aviso `GHSA-fc5q-39xc-vjpf` de `picomatch` não tinha versão corrigida em 17/11/2026. Os 16 achados transitivos de desenvolvimento seguem na issue #17. A exceção estrita expira em 17/12/2026; não usar `npm audit fix --force`.
- **HTML e navegação — controle existente:** o conteúdo histórico é limitado a tags/atributos permitidos, sem `dangerouslySetInnerHTML`, e links têm protocolo validado. Manter escape e revisar mudanças no importador e no renderer.
- **CSP e cabeçalhos — controle existente:** nonce por resposta, `strict-dynamic`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `X-Frame-Options`, `nosniff` e `noindex`. Este PR amplia as asserções E2E.
- **Formulários — integração futura:** atualmente o site prepara `mailto:` sem enviar nem armazenar dados no backend. Antes de envio real, implementar validação no servidor, antispam, controle de taxa e testes com destinatários de homologação.
- **Publicação — bloqueio intencional:** não existe deploy automático; a prévia não é indexável. Antes de produção, confirmar autorização institucional, backup/rollback, gestão de segredos, revisão e proteção da branch principal.

## Alterações deste PR

- GitHub Actions: uso de versões oficiais de Node 24, com **SHAs imutáveis** correspondentes a `actions/checkout@v7.0.1`, `actions/setup-node@v7.1.0` e `actions/upload-artifact@v7.0.2`.
- `actions/checkout` configurado com `persist-credentials: false`. O `GITHUB_TOKEN` já é restrito a `contents: read`.
- Testes de política para rejeitar tags móveis, actions desconhecidas, permissões de escrita, checkout com persistência de credenciais e triggers privilegiados.
- Testes Playwright ampliados para `nosniff`, política de referência, permissões de APIs, cache e diretivas de CSP.

## Pendências não resolvidas por este PR

1. **Issue #17:** correção oficial do `picomatch`, atualização segura do lockfile e remoção posterior da exceção. Expiração permanece em 17/12/2026.
2. **PR #16:** continua em Draft, sem autorização de merge. O presente PR não integra seu código de acessibilidade.
3. **Configurações do repositório:** revisar proteção de `main` em _Settings → Rules → Rulesets_ (ou _Branches_, conforme interface), exigindo PR, revisões, checks Linux/Windows e impedindo force-push e exclusão. Verificar disponibilidade das opções conforme o plano do GitHub.
4. **Segurança de produção:** a aprovação do CI não substitui pentest proporcional ao escopo, revisão de infraestrutura, proteção de dados e aceite institucional. O projeto ainda não deve ser publicado.
5. **Novas integrações:** qualquer backend, upload, CMS dinâmico ou envio de e-mail exige nova análise de abuso, autenticação/autorização, logs sem PII e limites de requisições antes de habilitar dados reais.

## Evidência de origem das actions

Releases oficiais consultados no GitHub em 17/11/2026, com tag/commit conferidos:

- `actions/checkout@v7.0.1` — `3d3c42e5aac5ba805825da76410c181273ba90b1`.
- `actions/setup-node@v7.1.0` — `949feb2413d6458794dcd2491c4babbbce0c15c1`.
- `actions/upload-artifact@v7.0.2` — `cf430e030ddbb5b0abf93d22962f4752f3646cd9`.

**Critério para aceitar este PR:** lint, formatação, TypeScript, testes unitários, proteção de segredos, auditoria npm controlada, build e Playwright aprovados em Linux e Windows no último commit, seguidos de revisão humana do diff. Não realizar merge nem deploy sem aprovação do mantenedor.
