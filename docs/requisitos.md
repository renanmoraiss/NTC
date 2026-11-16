# Requisitos, escopo e preservação

Data: 12/11/2026. Origem: briefing fornecido pelo usuário nesta sessão. Este registro não representa histórico anterior ao Git.

## Objetivo

Modernizar integralmente navegação, interface e experiência do NTC/UNIFEI, mantendo o patrimônio institucional, científico, técnico e histórico. Público: visitantes, pesquisadores, estudantes, engenheiros, empresas e solicitantes de serviços.

## Primeira execução

1. Inspecionar Windows, ferramentas e acesso GitHub.
2. Inicializar Git antes da implementação e criar documentação.
3. Auditar páginas públicas, URLs, recursos e formulários; criar matriz de preservação inicial.
4. Comparar Next.js com WordPress Headless e tema WordPress moderno; registrar decisão provisória.
5. Construir base local Next.js/React/TypeScript strict com navegação responsiva, componentes e CSS Modules.
6. Configurar e executar checks, testes e build; preparar CI sem deploy.
7. Registrar commits por marco, preparar remoto privado e relatar evidências e pendências.

## Regras de preservação

Não remover, inventar, reescrever, resumir indevidamente ou corrigir informações publicadas sem autorização. Preservar textos integrais, história, missão/visão/valores quando existentes, laboratórios, equipamentos, técnicas, serviços, cursos, pesquisa, projetos, publicações, notícias, eventos, parceiros, pessoas, fotografias, arquivos, links, contatos e funcionalidades. A reorganização visual não permite alterações semânticas.

Cada item inventariado deve ter URL original, destino planejado, evidência consultada, situação da implementação e pendência de validação. Descoberta não equivale a preservação comprovada. O menu não define o universo completo; investigar sitemaps, arquivos, busca, paginação e referências cruzadas. Dados desconhecidos ficam explicitamente pendentes.

## Interface e tecnologia

- Paleta V3.1: #0B1C2C, #12354A, #17B8C4, #E8EEF2, #FFFFFF. Visual industrial sóbrio, alinhamento preciso, bordas discretas, sem animações decorativas.
- Marca oficial intacta; fotografias reais do NTC; nenhuma imagem sintética ou banco genérico para representar a instituição.
- Cabeçalho e rodapé institucionais. Submenus exclusivos, acessíveis por teclado/toque, fecham por Escape/clique externo e restauram foco quando apropriado.
- Verificações em 320, 375, 390, 430, 768, 1024 e 1440 px, além de tamanho intermediário.
- Contatos e perfis confirmados. WhatsApp só com número oficialmente confirmado; equipe atual/ex-equipe depende de validação humana.
- App Router, Server Components quando apropriado, componentes reutilizáveis, separação de dados/integrações, erros tratados, TS strict, ESLint, formatação, testes unitários, integração, Playwright e acessibilidade.
- SEO: manter URLs ou mapear redirecionamentos; canonical correto; ambiente local/homologação sem indexação.

## Formulários e segurança

Inventariar campos, obrigatoriedade, validação, anexos, mensagens, confirmação, falhas e integrações. Não trocar formulários técnicos por genéricos. Envio real exige ambiente apropriado e autorização; nunca mostrar sucesso fictício. Planejar validação servidor, proteção contra abuso/CSRF quando aplicável, dados mínimos, anexos seguros e logs sem dados sensíveis.

Sem autenticação ou banco de dados desnecessários. Cabeçalhos HTTP e CSP compatíveis, segredos fora do Git, verificação de dependências e segredos no CI. Testes não são certificação de segurança.

## Limites e conclusão

Sem acesso administrativo, modificação do WordPress, migração destrutiva, envio real ou publicação de produção nesta execução. A arquitetura de implantação permanece condicionada à infraestrutura, integrações e aprovação institucional.

A modernização total só estará concluída quando o acervo e as funcionalidades estiverem comprovadamente preservados, formulários operacionais e testados, segurança/SEO/responsividade validados, GitHub sincronizado e coordenação tiver aprovado. A primeira base local não satisfaz esses critérios sozinha.
