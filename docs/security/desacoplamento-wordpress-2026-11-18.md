# Auditoria de desacoplamento do WordPress — 18/11/2026

## Escopo

Revisão do repositório `renanmoraiss/NTC-Website`, branch `fix/editorial-articles-and-clean-page-endings-2026` (PR #23), com foco em integrações ativas, URLs no HTML, assets, dados, formulários, scripts e migração de rotas. Este documento distingue **independência de execução** de **ausência de vestígios históricos**.

## Resultado da inspeção estática

| Superfície | Constatação |
| --- | --- |
| Frontend | Next.js 16 / React, sem pacote ou SDK WordPress nas dependências declaradas |
| Código de aplicação | 74 arquivos de fonte/configuração inspecionados; nenhuma chamada ativa a `/wp-json/`, `/wp-admin/`, `xmlrpc.php` ou recursos remotos `wp-content` identificada |
| Dados exibidos | 38 entradas preservadas no snapshot de conteúdo (14 páginas e 24 posts capturados; 6 anúncios vazios são removidos da apresentação) |
| Arquivos de mídia | Imagens usadas na interface têm caminhos locais em `/images/`; `next.config.ts` define `images.remotePatterns: []` |
| Navegação | `mapOriginalHref()` converte URLs do domínio de origem em rotas locais, resolve anexos por `asset-lookup.json` e descarta destinos legados não reconhecidos |
| Requisições | CSP com `img-src 'self'` e `connect-src 'self'`; teste Playwright aborta e acusa requisições a origens externas durante navegação |
| Formulários | Componente local prepara um rascunho `mailto:` no cliente; não usa Contact Form 7 nem endpoint do WordPress |
| SEO/rotas | Mantidas URLs históricas para compatibilidade e redirecionamentos locais; caminhos como `/category/`, `/author/` e `/dt_team/` **não** indicam execução de WordPress |

## Vestígios históricos intencionais

- `docs/inventory/`, `docs/architecture/0001-wordpress-integration.md` e `web/src/data/local-content.json`: evidências de origem e cópia estática, preservadas para rastreabilidade e integridade editorial.
- O snapshot ainda contém aproximadamente **220 links para o domínio de origem** e **dois links para arquivos em `wp-content/uploads`**. Eles são dados brutos, não links diretos publicados; o renderer os converte, elimina ou não os utiliza.
- `web/src/data/asset-lookup.json`: tabela de equivalências de URLs históricas de mídias para imagens locais, sem solicitação HTTP.
- `web/src/lib/archive.ts`: tradutor de links do conteúdo importado; não utiliza a API WordPress.
- `scripts/audit-public.mjs` e `scripts/capture-local-content.mjs`: ferramentas de migração histórica que podem fazer GET ao site anterior **somente se executadas manualmente com opt-in explícito**. Removidos os atalhos npm que antes facilitavam executar essas ferramentas por engano. Nenhum script de captura é chamado por `dev`, `build`, `start`, `check` ou CI.

Não apagar inventários, imagens ou aliases de rotas automaticamente: isso prejudicaria preservação de notícias, URLs antigas e a auditoria da migração.

## Proteções adicionadas no PR #23

1. `npm run check:decoupling` — verificação estática do código de aplicação, configuração de imagens, política CSP e dependências do frontend.
2. `npm run check` passa a executar esse novo gate.
3. O teste E2E percorre as **83 URLs históricas** e rejeita tags HTML que apontem para a origem antiga, scripts/arquivos WordPress e assinatura WordPress em `meta[name=generator]`.
4. A captura histórica exige `NTC_ALLOW_LEGACY_CAPTURE=yes` e deve continuar fora do fluxo operacional, sujeita a autorização explícita.
5. A fotografia do congresso passou a utilizar o arquivo original local, em vez da miniatura legada recortada.

## Limitações e pendências

- **Testes ainda não executados nesta revisão.** Rodar `npm run check`, `npm run build`, `npm run audit:policy` e `npm run test:e2e` no checkout atualizado e corrigir qualquer falha antes de aprovar o PR.
- **Implantação não auditada.** O domínio público `www.ntc.eng.br` ainda apresenta a interface anterior no momento desta revisão; o código Next.js está no repositório/ambiente local e não prova que DNS, hospedagem e cache do domínio já foram migrados.
- Não confundir `nenhuma dependência operacional do WordPress` com `nenhuma menção ao WordPress no histórico do repositório`: esta segunda condição não é verdadeira nem desejável sem um trabalho de reautoria e descarte de evidências.
- Na implantação futura, verificar configurações de DNS, proxy, CDN, certificados, redirecionamentos, respostas reais do servidor, rastreamento externo e headers de produção.

**Critério de aceite:** aprovação das verificações estáticas e E2E, revisão do HTML/rede local e homologação da implantação antes de afirmar independência também no domínio de produção.
