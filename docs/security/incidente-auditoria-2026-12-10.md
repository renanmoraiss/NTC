# Incidente de auditoria — 10/12/2026

O PR #85 passou nas verificações de código e PostgreSQL, mas a auditoria completa bloqueou cheerio, cheerio-select, css-select e css-what. A auditoria de produção havia passado.

Os avisos recentes de css-what (CVE-2026-141399, CVE-2026-141400 e CVE-2026-141401) indicam correção em 8.1.0. A árvore anterior utilizava 6.2.2 através de cheerio 1.2.0. Não forçar uma versão principal incompatível nem introduzir exceção de auditoria.

Remover Cheerio dos dois manifests e do lockfile, preservando dependências compartilhadas. As verificações HTTP existentes passam a inspecionar o HTML da resposta em template inerte no Chromium já utilizado pelo Playwright, sem inserir conteúdo no documento ou executar scripts. Preservar verificações de status, redirecionamento, conteúdo, imagens, links e ausência de referências legadas.

A correção ainda exige npm ci, auditoria completa e de produção, testes de navegador Linux/Windows e todos os demais gates. Não declarar homologação antes das evidências do CI.
