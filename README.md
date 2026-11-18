# NTC / UNIFEI — modernização institucional

Reconstrução iniciada em 12/11/2026 para o Núcleo de Tecnologia em Compósitos da Universidade Federal de Itajubá. Fonte institucional: https://www.ntc.eng.br/.

## Estado da migração local — novembro de 2026

A aplicação em **Next.js 16, React e TypeScript** apresenta Home, Contato, 14 páginas institucionais e 18 notícias históricas publicáveis, além de equipe, parceiros e galerias. O catálogo independente está em `web/src/data/site-content.json`, com URLs internas já convertidas, sem dados de autoria ou comentários herdados da plataforma anterior. As 24 notícias originalmente inventariadas, incluindo 6 anúncios sem conteúdo, estão preservadas exclusivamente como evidência em `docs/inventory/wordpress-snapshot.json`. As imagens utilizadas são locais em `web/public/images`.

O projeto contém 83 rotas previstas a partir do sitemap anterior. **Cobertura de URL não significa migração integral do conteúdo:** sete biografias e quatro identificadores antigos de organizações exigem documentação complementar, e o envio de formulário depende do programa de e-mail do visitante, sem backend. Não houve alteração no site publicado.

Leia [Migração Local de 2026](docs/MIGRACAO-LOCAL-2026.md) para as limitações e detalhes de recuperação. Os textos e políticas mais recentes permanecem sujeitos à revisão institucional.

## Documentação

- [Requisitos e escopo](docs/requisitos.md)
- [Pendências](docs/pendencias.md)
- [Histórico de decisões](docs/decisions/contexto-inicial.md)
- [Auditoria pública e limites](docs/inventory/auditoria-publica.md)
- [Matriz de preservação](docs/inventory/matriz-preservacao.csv)
- [Inventário dos formulários](docs/inventory/formularios.md)
- [ADR de integração WordPress](docs/architecture/0001-wordpress-integration.md)
- [Design System](docs/design/design-system.md)
- [Segurança](docs/security/modelo-ameacas.md)
- [Plano de testes](docs/testing/plano.md)
- [Homologação, implantação e rollback futuros](docs/architecture/implantacao.md)

## Ambiente verificado

Windows / PowerShell; Node.js 24.21.0; npm 11.19.0 via `npm.cmd`; Git 2.55.0.windows.5. GitHub CLI não encontrada no PATH. O conector GitHub está autenticado, mas isso não comprova autenticação para `git push`.

Use `npm.cmd` e `npx.cmd` no PowerShell: a política local bloqueia os wrappers `.ps1`. Não é necessário mudar a política do Windows. As versões exatas estão no lockfile; `npm ci` reproduz a instalação.

`web/next-env.d.ts` é gerado pelo Next.js e fica fora do versionamento. `npm.cmd run typecheck`, `dev` e `build` o regeneram; não edite seus imports manualmente. Isso evita diferenças automáticas entre os tipos de desenvolvimento e produção.

## Executar e visualizar no Windows / VS Code

No terminal PowerShell:

```powershell
Set-Location -LiteralPath 'C:\Users\Renan Morais\Downloads\NTC-Website'
code .
npm.cmd ci
npm.cmd run dev
```

Abra http://127.0.0.1:3000. O terminal integrado do VS Code aceita os mesmos comandos. Para encerrar, use Ctrl+C. Em um clone novo, execute os comandos na raiz do clone. Não há variáveis secretas, banco de dados ou login necessários para a base local.

## Validar

```powershell
Set-Location -LiteralPath 'C:\Users\Renan Morais\Downloads\NTC-Website'
npm.cmd run check
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run audit:policy
npm.cmd audit --omit=dev --audit-level=high
```

Até existir correção oficial para `picomatch`, a auditoria completa padrão (`npm.cmd audit --audit-level=high`) pode falhar com o aviso já conhecido: **não trate esse resultado como erro resolvido**. `npm.cmd run audit:policy` executa a auditoria completa e a auditoria de produção com uma exceção **estrita, somente para dependências de desenvolvimento e com expiração em 17/12/2026**. Novos riscos continuam bloqueando o comando e o CI. Veja [a política e a aprovação registrada](docs/security/picomatch-excecao-temporaria.md) e a [issue #17](https://github.com/renanmoraiss/NTC-Website/issues/17).

O E2E inicia e encerra seu próprio servidor em http://127.0.0.1:3100 a partir do build. Essa porta deve estar livre. Relatório em `web/playwright-report/index.html`; capturas em `artifacts/`. Não são baselines visuais aprovadas. Para visualizar o build manualmente, use `npm.cmd run start` e abra http://127.0.0.1:3000.

`npm.cmd run format` aplica a formatação. `npm.cmd run check:decoupling` verifica estaticamente que o frontend não carrega recursos nem consulta APIs do WordPress. Não é necessário acesso à internet para navegar na aplicação local já instalada; links externos de instituições e currículos precisam de conexão.

## Estrutura

```text
.github/       CI e atualização de dependências; sem deploy
docs/          requisitos, inventário histórico isolado, decisões, design e testes
scripts/       auditoria pública e verificação de segredos
web/public/    imagens originais com procedência no inventário
web/src/app/   App Router, Home, Contato, páginas institucionais, erros e robots
web/src/data/  catálogo editorial próprio e tipos dos elementos publicados
web/src/components/  navegação, rodapé, conteúdo e canais de contato
web/src/lib/   dados institucionais e contratos de navegação
web/src/styles/      tokens e estilos globais
web/tests/     unitários, integração de preservação e E2E
```

O frontend não consulta o WordPress em runtime. O catálogo final em `web/src/data/site-content.json` contém **32 entradas publicadas, 107 referências a imagens locais e nenhum endereço do domínio antigo**. O snapshot e a tabela de equivalência de mídias foram movidos para `docs/inventory/`, fora de `web/src/data`; apenas testes de preservação e documentação os utilizam. Os arquivos de inventário, URLs antigas e scripts de captura são **evidências históricas da migração**, não integrações do site. As ações `audit:public` e `capture:content` foram retiradas dos atalhos npm para prevenir recapturas acidentais; os scripts legados exigem opt-in explícito (`NTC_ALLOW_LEGACY_CAPTURE=yes`) e autorização antes de qualquer uso. O renderer usa elementos React permitidos, sem executar HTML, scripts ou estilos do WordPress. A CSP usa nonce por resposta e renderização dinâmica; a aplicação está temporariamente configurada como não indexável. Existe formulário de contato local que prepara um e-mail no dispositivo do visitante, mas **não** envia dados para um servidor; não há analytics ou cookies de rastreamento. A auditoria de desacoplamento está em [`docs/security/desacoplamento-wordpress-2026-11-18.md`](docs/security/desacoplamento-wordpress-2026-11-18.md).

LinkedIn foi confirmado pelo responsável pelo projeto. Em 13/11/2026, o responsável informou que Instagram e WhatsApp ainda não existem e pediu manter os controles visíveis: eles abrem um aviso de indisponibilidade, sem link fictício. O telefone fixo não é presumido como WhatsApp. A configuração está em `web/src/lib/contact-links.ts` e `web/src/lib/institutional-content.ts`.

## Versionamento

Remoto confirmado pelo usuário: [renanmoraiss/NTC-Website](https://github.com/renanmoraiss/NTC-Website), verificado como privado e inicialmente vazio. `main` contém a fundação e as atualizações revisadas por Pull Requests. Em 17/11/2026, o PR #18 de segurança foi integrado sob aceitação temporária de risco, enquanto o PR #16 de acessibilidade permanece em Draft, sem merge. O Git usa a conta `renanmoraiss` já cadastrada no Git Credential Manager; a conexão de aplicativo GitHub disponível nesta sessão pertence a outra conta. Nenhum token é incluído nos arquivos ou no remoto.

GitHub CLI não instalada; o transporte Git e a API autenticada permitem sincronização e PR. Não fazer merge sem aprovação. Não habilitar deploy de produção nesta fase. O sandbox exigiu uma exceção `safe.directory` limitada ao comando e ao caminho deste checkout; nenhuma configuração global foi alterada.

## Atualizações de 2026 e próximas etapas

O inventário técnico e a migração vigente estão descritos em [`docs/MIGRACAO-LOCAL-2026.md`](docs/MIGRACAO-LOCAL-2026.md); as notas editoriais da rodada anterior permanecem em [`docs/ATUALIZACAO-NTC-2026.md`](docs/ATUALIZACAO-NTC-2026.md), como histórico de desenvolvimento. A próxima etapa é confirmar com a coordenação dados atuais de equipe, serviços, projetos, acreditação e publicações.

Após extrair o ZIP no Windows, execute `npm.cmd ci`, `npm.cmd run format`, `npm.cmd run check` e `npm.cmd run build`. Para revisão de navegador, instale o Chromium do Playwright e rode `npm.cmd run test:e2e`.

## Independência operacional e titularidade do conteúdo

Toda a interface e o catálogo da nova aplicação são servidos pelo próprio projeto, sem requisições ao CMS anterior. A existência de fotografias e textos dentro do repositório, entretanto, **não transfere automaticamente direitos autorais**: a autorização institucional de uso de fotos, logos e textos deve ser confirmada pela coordenação do NTC antes da publicação definitiva. O inventário conserva a proveniência para essa verificação.
