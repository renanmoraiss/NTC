# Auditoria de desacoplamento do WordPress — 18/11/2026

## Escopo

Revisão do repositório `renanmoraiss/NTC-Website`, branch `fix/editorial-articles-and-clean-page-endings-2026` (PR #23), com foco em integrações ativas, URLs no HTML, assets, dados, formulários, scripts e migração de rotas. Este documento distingue **independência de execução** de **ausência de vestígios históricos**.

## Resultado da inspeção estática

- **Frontend:** Next.js 16 / React, sem pacote ou SDK WordPress nas dependências declaradas.
- **Código de aplicação:** 74 arquivos de fonte e configuração inspecionados; não foi encontrada chamada ativa a `/wp-json/`, `/wp-admin/`, `xmlrpc.php` nem recursos remotos `wp-content`.
- **Dados exibidos:** catálogo editorial independente com 32 entradas (14 páginas e 18 notícias); o snapshot histórico completo de 38 entradas está fora do código da aplicação.
- **Arquivos de mídia:** imagens usadas na interface estão em caminhos locais `/images/`; `next.config.ts` define `images.remotePatterns: []`.
- **Navegação:** o catálogo publicado já contém endereços locais; o tradutor de URLs históricas foi retirado do runtime e existe somente no suporte aos testes de migração.
- **Requisições:** CSP com `img-src 'self'` e `connect-src 'self'`; Playwright aborta e acusa requisições a origens externas durante a navegação.
- **Formulários:** componente local prepara um rascunho `mailto:` no navegador; não utiliza Contact Form 7 nem endpoint do WordPress.
- **SEO e rotas:** URLs históricas são mantidas por compatibilidade; `/category/`, `/author/` e `/dt_team/` não indicam execução de WordPress.

## Vestígios históricos intencionais

- `docs/inventory/wordpress-snapshot.json`, `docs/inventory/wordpress-asset-lookup.json` e documentação arquitetural: evidências históricas de origem, preservadas **fora da pasta `web/src/data`**, sem importação pelo frontend.
- O snapshot arquivado preserva aproximadamente **220 referências originais ao domínio antigo** e dois links a anexos; esses metadados servem somente à rastreabilidade. O novo `site-content.json` não contém endereço do domínio ou termos de interface WordPress.
- `docs/inventory/wordpress-asset-lookup.json`: tabela histórica consultada somente pelos testes de migração, sem importação no bundle.
- `web/src/lib/archive.ts`: agora contém apenas categorização e paginação locais. O tradutor legado reside em `web/tests/helpers/legacy-link-map.ts`, exclusivamente para testes.
- `scripts/audit-public.mjs` e `scripts/capture-local-content.mjs`: ferramentas de migração histórica que podem fazer GET ao site anterior **somente se executadas manualmente com opt-in explícito**. Removidos os atalhos npm que antes facilitavam executar essas ferramentas por engano. Nenhum script de captura é chamado por `dev`, `build`, `start`, `check` ou CI.

Não apagar inventários, imagens ou aliases de rotas automaticamente: isso prejudicaria preservação de notícias, URLs antigas e a auditoria da migração.

## Separação definitiva dos arquivos utilizados pela aplicação

- `web/src/data/site-content.json` é a fonte do frontend: **32 entradas, 107 referências de imagem locais, 172 links internos e 137 links acadêmicos/externos distintos por ocorrência**, sem links nem textos residuais da instalação antiga.
- Foram excluídas do catálogo final 15 configurações de formulários de comentários herdados. Notícias individuais preservam título, data, imagem e texto original, sem módulos antigos de comentários ou autoria automática.
- Todas as 107 referências a imagens do catálogo foram confrontadas com arquivos existentes em `web/public/images` na árvore Git da branch.
- O arquivo bruto `local-content.json` e a tabela `asset-lookup.json` foram retirados de `web/src/data` e arquivados em `docs/inventory`.
- O runtime não importa mais `mapOriginalHref()` nem URLs do WordPress. Compatibilidade com 83 rotas antigas é mantida na aplicação por rotas Next.js próprias.
- O novo verificador `check:decoupling` valida a separação física dos arquivos, URLs do catálogo, disponibilidade das imagens, CSP e dependências.

## Proteções adicionadas no PR #23

1. `npm run check:decoupling` — verificação estática do código de aplicação, configuração de imagens, política CSP e dependências do frontend.
2. `npm run check` passa a executar esse novo gate.
3. O teste E2E percorre as **83 URLs históricas** e rejeita tags HTML que apontem para a origem antiga, scripts/arquivos WordPress e assinatura WordPress em `meta[name=generator]`.
4. A captura histórica exige `NTC_ALLOW_LEGACY_CAPTURE=yes` e deve continuar fora do fluxo operacional, sujeita a autorização explícita.
5. A fotografia do congresso passou a utilizar o arquivo original local, em vez da miniatura legada recortada.

## Limitações e pendências

- **Testes ainda não executados nesta revisão.** Rodar `npm run check`, `npm run build`, `npm run audit:policy` e `npm run test:e2e` no checkout atualizado e corrigir qualquer falha antes de aprovar o PR.
- **Titularidade e autorizações:** copiar fotografias, logomarcas e textos para o novo repositório não transfere direitos autorais; confirmar permissões institucionais e de terceiros antes da publicação.
- **Implantação não auditada.** O domínio público `www.ntc.eng.br` ainda apresenta a interface anterior no momento desta revisão; o código Next.js está no repositório/ambiente local e não prova que DNS, hospedagem e cache do domínio já foram migrados.
- Não confundir `nenhuma dependência operacional do WordPress` com `nenhuma menção ao WordPress no histórico do repositório`: esta segunda condição não é verdadeira nem desejável sem um trabalho de reautoria e descarte de evidências.
- Na implantação futura, verificar configurações de DNS, proxy, CDN, certificados, redirecionamentos, respostas reais do servidor, rastreamento externo e headers de produção.

**Critério de aceite:** aprovação das verificações estáticas e E2E, revisão do HTML/rede local e homologação da implantação antes de afirmar independência também no domínio de produção.
