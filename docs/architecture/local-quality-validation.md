# Homologação local complementar — Fase 05

## Escopo e decisão

A homologação local é uma evidência técnica complementar, não uma execução do GitHub Actions. O gate obrigatório hospedado permanece inalterado e não é declarado aprovado. O impedimento de faturamento informado no PR #115 não autoriza falsificar status, remover checks ou realizar merge. Não houve autorização de importação institucional nem de uso dos quatro bancos existentes nas provas descartáveis.

## Registro da homologação de 13 de dezembro de 2026

- Base das provas PostgreSQL, persistência e HTTP administrativo: `1a056a8c30aec230be844d30a6e4632acb94a46b`.
- Revisão web integrada: `7196cbdc7e5defca4b6086f9b0d1da2251b0825c`.
- Entre as duas revisões, somente `web/src/app/page.tsx` e `web/src/components/site-footer.tsx` mudaram. O prefetch especulativo foi desativado nesses links. Não houve mudança de SQL, MFA, autorização, dependências ou configuração de testes.
- Linux: qualidade 444/444, revisão complementar CMS 119/119, Playwright 102/102, build e auditoria aprovados na revisão web.
- Windows: qualidade 444/444 e repetições Quem Somos e Parceiros 10/10 no patch candidato; igualdade do patch conferida antes e depois do commit. Playwright integral 102/102, build e auditoria aprovados no candidato que originou a revisão web.
- PostgreSQL: três execuções independentes de 27 cenários, totalizando 81 execuções e 81 bloqueios observados; autoridade durável aprovada nas três. Persistência EA.6B e HTTP administrativo EA.6C (13 testes HTTP e autenticação) aprovados na base. Não são novas execuções no commit web.
- Reconciliação: 368 registros em dez coleções, 158 relações simbólicas, 320 blocos, 139 mídias verificadas, 138 decodificadas e uma incompatível. Zero registros autorizados. Revisão de campos, identidade, direitos e referências permanece necessária.

Falhas anteriores foram preservadas. O diagnóstico independente registrou regressões do relógio WSL; a sincronização do Windows foi corrigida e o monitoramento posterior não detectou grandes saltos. A relação causal com todas as falhas não foi demonstrada de forma exaustiva. A regressão Windows foi investigada por trace e tratada com redução de prefetch, sem retries nem extensão do timeout. Os tempos observados não constituem benchmark controlado.

## Evidências e integridade

Os relatórios completos permanecem fora do Git, em `ntc-quality-evidence`, nos respectivos ambientes locais. Os identificadores abaixo são relativos ao diretório do commit de origem; não representam URLs públicas nem artefatos do CI hospedado. Os manifestos SHA-256 foram conferidos novamente antes da preparação deste registro. Hashes comprovam integridade dos arquivos conferidos, não autenticidade independente de quem executou os testes.

| Evidência                                                                                   | SHA-256 do manifesto                                               |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Linux web / `linux-web.LZuGmT0o`                                                            | `16ca4cfd2332acddcb2625fe715b661e90cb39c8dd9516e3e69a737ac13c6a38` |
| Linux base / `consolidation-resume.fRJlV9B4`                                                | `fc4402776691b9c0ec5c521e18cd0bf7568985a2b7374b0e96552aa4850fa553` |
| Linux base / `consolidation-linux.TMMaXgfX` (falha preservada e persistência reaproveitada) | `040c4b9588b6f0cf44f7930c41f390412f439e4ad85dd5f07a0048509be12ab9` |
| Persistência / `persistence-reused`                                                         | `dfb65e3a9d122a91506a70da8d45c38adb888886ec297e8c02f0526b4c588cb8` |
| Windows base / `windows-20261213-090541` (falha original preservada, manifesto UTF-8)       | `130493a5e238a5ee580a6779d50deb0441c0b27cb77ea6113306308f3c9606ee` |
| Windows candidato / `windows-prefetch-candidate-20261213-124426-350fee13`                   | `246b87972b9648037ac36e7c61c851356fc7e85782d2f7285bac6e39c83910e6` |
| Windows final / `windows-prefetch-final-20261213-125305-41a0eb4a`                           | `26f8f049637b11076c77d629e3125db096b75a935c9b53fd21714cad532e3c22` |

## Procedimento local reutilizável

### Pré-requisitos e isolamento

- Usar clone independente, árvore limpa e SHA explícito. Não copiar `.env`, `.local` ou `node_modules` de outro clone.
- Registrar versões do sistema, Node.js e npm. Nesta homologação foram usados Node.js 24.23.0, npm 11.21.3, Windows e Ubuntu 24.04 em WSL 2 NAT com Docker Engine local.
- Conferir sincronização NTP do Windows e Linux; antes de testes temporais, medir regressões comparando `CLOCK_REALTIME` com `CLOCK_MONOTONIC` e `CLOCK_MONOTONIC_RAW`. Se houver anomalias, interromper e corrigir o ambiente. Não alterar relógio durante os testes.
- Confirmar que as portas 15432, 15433, 3200, 3201 e, para navegador, 3100 estão livres nos ambientes pertinentes. O Docker deve estar sem contêineres, inclusive parados. Registrar volumes antes e depois, sem excluir recursos alheios.
- Não exportar credenciais reais ou metadados fictícios de CI. O acesso ao socket Docker equivale a privilégios elevados; conceder somente ao processo autorizado, nunca a código não revisado.

### Qualidade geral e navegador

Na raiz do clone, com falhas fatais e preservação do código de saída, executar:

```sh
npm ci
npm run check
node experiments/cms-migration/local-review.mjs
npm run build
npm run audit:policy
npm run test:e2e
```

Instalar previamente o Chromium Playwright com `npx --no-install playwright install --with-deps chromium` no diretório `web` no Linux, ou `npx.cmd --no-install playwright install chromium` no Windows. No PowerShell usar `npm.cmd` e `npx.cmd`, verificando `$LASTEXITCODE` a cada comando externo. Guardar relatórios e capturas da suíte principal antes de repetir, no diretório `web` no Windows:

```powershell
npx.cmd --no-install playwright test --grep "aba Parceiros abre" --repeat-each=5
npx.cmd --no-install playwright test --grep "aba Quem Somos abre" --repeat-each=5
```

Preservar relatórios distintos para cada rodada, inclusive falhas. Não usar retries para ocultar falhas nem confundir capturas de revisão com baseline visual aprovada.

### Provas reais PostgreSQL e CMS no Linux

Usar as entradas locais explícitas já existentes, sem alterar o caminho hospedado. Antes da persistência, preparar `.local/cms-foundation` com `node scripts/prepare-cms-foundation.mjs`; antes do HTTP administrativo, preparar `.local/cms-admin` com `node scripts/prepare-cms-admin.mjs`. Em cada diretório preparado, executar instalação estrita, inventário de scripts, auditoria e testes:

```sh
npm ci --engine-strict --strict-peer-deps --strict-allow-scripts --workspaces=false
npm install-scripts ls
npm audit --audit-level=info
npm test
```

Na foundation também executar `PAYLOAD_DISABLE_DEPENDENCY_CHECKER=true node --test payload-framework.test.mjs` e as verificações de esbuild especificadas no workflow. Voltar à raiz antes das provas reais. Com Node 24.23.0 instalado no caminho usado nesta homologação, executar individualmente, apenas em ambiente descartável autorizado:

```bash
sudo -u "$(id -un)" -g docker -- /usr/bin/env -i \
  HOME="$HOME" PATH="$HOME/.local/opt/node-v24.23.0-linux-x64/bin:/usr/bin:/bin" \
  LANG=C.UTF-8 NTC_POSTGRES_LOCAL=1 \
  /bin/bash scripts/ci/postgres-infrastructure.sh --local-docker-poc

sudo -u "$(id -un)" -g docker -- /usr/bin/env -i \
  HOME="$HOME" PATH="$HOME/.local/opt/node-v24.23.0-linux-x64/bin:/usr/bin:/bin" \
  LANG=C.UTF-8 NTC_CMS_PERSISTENCE_LOCAL=1 \
  /bin/bash scripts/ci/cms-persistence.sh --local-docker-poc

sudo -u "$(id -un)" -g docker -- /usr/bin/env -i \
  HOME="$HOME" PATH="$HOME/.local/opt/node-v24.23.0-linux-x64/bin:/usr/bin:/bin" \
  LANG=C.UTF-8 NTC_CMS_ADMIN_HTTP_LOCAL=1 \
  /bin/bash scripts/ci/cms-admin-http.sh --local-docker-poc
```

Os executores usam PostgreSQL fixado por digest, credenciais sintéticas, isolamento de rede e cleanup próprio. Conferir resultados, contêineres, volumes e portas após cada execução. Não reaproveitar relatórios de outro SHA como se fossem novos. Quando uma revisão posterior muda apenas arquivos comprovadamente fora do escopo das provas, é possível manter a evidência anterior com a identificação explícita da base, o diff revisado e a justificativa; não se trata de equivalência automática ao gate hospedado.

### Registro e decisão

Registrar SHA, comandos, códigos de saída, versões, relatórios de teste, escopo do diff e estado da árvore antes e depois. Gerar manifestos fora do conjunto de arquivos que estão sendo gravados. No Windows PowerShell 5.1 usar CSV UTF-8 explícito tanto na exportação quanto na importação, computando os hashes antes de escrever o manifesto. Verificar todos os registros e somente então anunciar sucesso. Preservar falhas sem substituir suas evidências por novas rodadas.

A aprovação local permite apresentar o resultado para revisão no PR, mas não autoriza merge, publicação, deploy ou importação. Qualquer decisão de mudança do mecanismo obrigatório exige revisão e autorização próprias.
