# Plano de testes da primeira base

- `npm.cmd run check`: ESLint, Prettier, TypeScript strict, Vitest e scanner local de padrões de segredo.
- `npm.cmd run build`: compilação de produção, sem depender do WordPress ou de fontes remotas.
- `npm.cmd run test:e2e`: Playwright contra servidor local de produção em 127.0.0.1:3100; sem enviar formulários reais ou abrir administração. Instalar Chromium com `npx.cmd playwright install chromium` antes.
- Unitários: habilitação do WhatsApp depende de número válido e evidência institucional. Números sintéticos existem somente em testes, nunca na configuração pública.
- Integração: parágrafos transcritos comparados ao snapshot público, 16 destinos comparados ao sitemap, SHA256 dos assets originais.
- E2E: exclusividade dos submenus, Escape/foco, clique fora, teclado/mobile, contato, 404, CSP/hidratação e nonce por resposta, bloqueio de indexação, ausência de envio fictício.
- Responsividade: Home e Contato em 320,375,390,430,600,768,1024 e1440px; screenshots desktop/mobile para inspeção manual. Capturas não são uma baseline V3.1 aprovada.
- Acessibilidade: axe com WCAG2 A/AA e2.1 AA, desktop/mobile e submenu aberto. Complementar com leitor de tela, zoom, orientação e revisão humana antes da homologação.
- CI: instalação por lockfile, check/build/audit/E2E, artefatos de navegador. Sem deploy ou merge automático.

Limitações: Chromium inicialmente; Firefox/WebKit e dispositivos físicos pendentes. Nenhum envio/entrega, backend de formulários, acervo integral ou integração CMS validado. Scanner de segredos reconhece padrões selecionados e arquivos sensíveis; não garante ausência de todos os segredos nem substitui análise do histórico.
