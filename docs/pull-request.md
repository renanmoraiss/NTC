# Fundação local do site NTC / UNIFEI

Cria a primeira base modular para modernizar a navegação e a apresentação institucional, mantendo o WordPress como fonte oficial. Home e Contato locais exibem conteúdo rastreável e encaminham os demais destinos e solicitações para os fluxos existentes. A migração integral continua pendente.

- Next.js, React, TypeScript strict e CSS Modules; identidade V3.1 aplicada a partir do briefing, marcas/fotos oficiais e navegação acessível com apenas um submenu aberto.
- Auditoria de 83 URLs de sitemap, 210 mídias e sete formulários; matriz de preservação, comparação headless/tema WordPress, modelo de ameaças e plano de implantação.
- CSP com nonce, prévia sem indexação, ausência de envio fictício, testes de preservação e CI sem deploy.

Validação local: lint, formatação, typecheck, 14 testes unitários/integração, build e 14 testes Playwright passaram. Verificações incluem oito larguras, axe, foco/teclado, CSP e integridade das imagens. Auditoria npm sem vulnerabilidades conhecidas após correção transitiva de minimatch.

Limites: sem integração CMS/formulários de envio, preservação integral, aprovação visual institucional ou publicação. WhatsApp e redes aguardam confirmação. ESLint 9 possui pendência de manutenção por incompatibilidade declarada dos plugins com a linha 10; detalhes em docs/security/dependencias.md. Capturas não representam baseline aprovada.

PR para revisão. Não realizar merge ou deploy automaticamente. Relatório em docs/testing/relatorio-inicial.md e pendências em docs/pendencias.md.
