# Plano de validação — site independente

1. `npm.cmd ci` com Node 24 e npm 11 em pasta limpa.
2. `npm.cmd run check` incluindo validações de código, dados, assets, segredos e ausência de dependências de CMS remoto.
3. `npm.cmd run build` sem serviços externos de conteúdo.
4. `npx.cmd playwright install chromium` e `npm.cmd run test:e2e` com servidor exclusivamente local. Bloquear e reprovar requisições externas.
5. Revisão visual em 320px, 375px, 768px e 1440px.
6. `npm.cmd run audit:policy` e revisão das ressalvas de segurança.
7. Implantação separada, após aprovação, com auditoria de DNS, SSL, headers, redirecionamentos, cache e HTML efetivamente servido.

Não registrar testes não executados como aprovação.
