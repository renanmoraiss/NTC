# NTC Website 2.0

Proposta aprovada para desenvolvimento incremental, não para publicação no domínio oficial.

## Princípios

- Preservar o site público, suas URLs, a acessibilidade e a identidade visual atual.
- Manter a independência do WordPress legado e documentar a futura transferência de responsabilidade institucional. O repositório permanece inicialmente com o desenvolvedor.
- Separar o conteúdo editável do design. Editores não modificam código, templates ou CSS.
- Validar Payload CMS, PostgreSQL e armazenamento persistente de objetos em prova de conceito antes de adicionar dependências de produção.

## Arquitetura alvo

Monólito modular Next.js/TypeScript com área pública e painel administrativo autenticado. PostgreSQL para conteúdo, relações, versões e contas. Mídias em armazenamento persistente. Frontend consome apenas conteúdo publicado e validado, sem executar HTML arbitrário.

Papéis iniciais: administrador, editor e autor. Acesso negado por padrão; autorização por operação no servidor, prévias autenticadas, auditoria, MFA, revogação de sessões, limites de abuso e validação de uploads são critérios de homologação. Backups coordenados de banco e mídia devem ter restauração testada.

## Entregas incrementais

1. Preparação para produção: política fechada por padrão, SEO, segurança e reversão.
2. Fundação do CMS: compatibilidade Payload/Next/React/Node, migrations PostgreSQL e testes em banco descartável.
3. Identidade e acesso: autenticação, permissões, sessões e auditoria.
4. Modelagem: notícias, páginas, laboratórios, equipamentos, equipe, publicações, parceiros e mídia.
5. Migração: importação idempotente do catálogo local, reconciliação de contagens, relações e URLs.
6. Interface administrativa: design NTC, idioma português e acessibilidade.
7. Fluxo editorial: rascunhos, revisão, publicação, histórico, prévias e biblioteca de mídia.
8. Integração pública: adaptador de conteúdo e testes de equivalência.
9. Homologação: segurança, desempenho, recuperação de backups e aprovação institucional.
10. Lançamento oficial: DNS, HTTPS, indexação, monitoramento e reversão.

Cada entrega usa branch, PR e revisão do mantenedor. A primeira etapa não altera o CMS anterior, DNS, design ou conteúdo. Os testes de independência permanecem válidos até a integração aprovada do CMS próprio. Bloqueios de segurança devem ser resolvidos antes do merge.

Entre 03C.1 e 03C.2, a frente transversal de [engenharia e homologação automatizada](engineering-ci.md) estabeleceu a equivalência de CI para as suítes existentes, migrations, concorrência PostgreSQL, persistência Payload e HTTP administrativo. EA.7 consolida a política antes de retomar 03C.2; não antecipa a integração do CMS ao runtime.
