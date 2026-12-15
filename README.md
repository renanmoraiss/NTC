# NTC / UNIFEI — site institucional próprio

Aplicação institucional em **Next.js 16, React, TypeScript e CSS Modules**, construída para funcionar independentemente de qualquer outro site ou CMS.

## Conteúdo do projeto

- 14 páginas institucionais originais, seis páginas de laboratórios físicos, 18 notícias e páginas de equipe, parceiros, projetos e serviços.
- Conteúdo editorial próprio armazenado em `web/src/data/site-content.json`.
- Imagens, logos e retratos hospedados em `web/public/images/`.
- Navegação, busca e arquivos por categorias implementados na aplicação.
- Formulários que preparam um rascunho de e-mail no computador do visitante, sem envio para um servidor.
- 83 caminhos protegidos por testes de navegador e inventário de rotas local.
- Manifesto de integridade dos arquivos de mídia, com SHA-256 ou Git SHA de conteúdo, em `web/tests/fixtures/asset-manifest.json`.

A interface não importa dados de CMS externos, não consulta APIs do site anterior e não depende de fontes, scripts, imagens ou CSS remotos. Links para currículos acadêmicos ou redes sociais só são abertos mediante ação do visitante.

## Desenvolvimento local — PowerShell

Na pasta do projeto:

```powershell
npm.cmd ci
npm.cmd run dev
```

Abrir `http://127.0.0.1:3000`. É necessário Node 24 e npm 11; versões das dependências estão fixadas no lockfile.

## Verificações

```powershell
npm.cmd run check
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run audit:policy
```

`npm run check` inclui lint, TypeScript, Vitest, segredos, rotas, integridade de conteúdo, independência técnica e controles de CI. O Playwright usa o servidor local e bloqueia acessos automáticos a outras origens. A [política de homologação automatizada](docs/architecture/engineering-ci.md) define quando o CI substitui a repetição local e quais verificações continuam exigindo evidência complementar. O CI executa seis jobs e exige sete artefatos; não é necessário repetir localmente cenários equivalentes já homologados no commit e base atuais. Uma falha de faturamento ou execução do GitHub Actions não significa aprovação dos testes.

O Prettier é informativo: `npm run format:check` verifica a formatação separadamente e mantém seu código de saída; `npm run format` corrige os arquivos. O CI Linux registra a verificação sem bloquear os checks obrigatórios. No VS Code, a extensão recomendada formata ao salvar.

A auditoria de dependências bloqueia qualquer vulnerabilidade conhecida em produção ou desenvolvimento, sem exceções. O [registro histórico do picomatch](docs/security/picomatch-excecao-temporaria.md) documenta a política anterior.

Consulte também a [conciliação com o relatório fotográfico](docs/architecture/relatorio-fotografico-ntc.md) e as instruções de importação das imagens antes de aprovar a atualização.

## Publicação

O site novo **não foi implantado** no domínio oficial por esta mudança. O projeto está com `noindex` e exige revisão de hospedagem, DNS, formulários, segurança, permissões de uso de conteúdo e aprovação institucional antes de publicação. Merges de PRs do CMS podem ser executados pelo agente sob autorização do mantenedor e gate aprovado; nenhum deploy é autorizado automaticamente.

Consulte [arquitetura autônoma](docs/architecture/site-autonomo.md), [modelos de ameaça](docs/security/modelo-ameacas.md) e [pendências de homologação](docs/pendencias.md).

Conteúdo hospedado localmente e licença/titularidade são coisas distintas: autorizações de imagens, textos e marcas devem ser verificadas antes do lançamento.

A evolução para um CMS próprio está documentada em [NTC Website 2.0](docs/architecture/ntc-cms-roadmap.md). Consulte também o [procedimento de publicação controlada](docs/architecture/publicacao-producao.md). O CMS ainda não integra o site público. A [prova de conceito isolada](docs/architecture/cms-foundation-poc.md) valida os pré-requisitos antes da integração.

A [integração administrativa experimental](docs/architecture/cms-admin-poc.md) mantém o painel fora do workspace público até a integração aprovada da fase de identidade; os smoke tests HTTP e a autenticação nativa experimental já foram homologados em CI.

O [ADR 001 — Payload-first](docs/architecture/adr-001-payload-first.md), aprovado pelo mantenedor, redefine a fase 03 para aproveitar a autenticação e autorização do Payload. O [plano de transição](docs/architecture/cms-payload-first-transition.md) preserva os experimentos anteriores e o CI atual até substituição com cobertura comprovada. Nenhuma mudança de runtime ou publicação nesta formalização.
