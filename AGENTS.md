# NTC / UNIFEI — regras do projeto

Leia README.md e docs/requisitos.md antes de implementar. O briefing fornecido pelo usuário em 12/11/2026 é a fonte dos requisitos.

- O site https://www.ntc.eng.br/ é a fonte primária institucional. Preservar textos, URLs, imagens, documentos, pessoas, datas, formulários e funcionalidades. Não inventar, resumir ou corrigir conteúdo institucional sem autorização. Registrar divergências em docs/pendencias.md.
- A V3.1 é uma direção visual aprovada anteriormente; não é uma implementação reutilizável nem aprovação desta base nova. Código e histórico começam agora.
- Implementação local em Next.js, React, TypeScript strict e CSS Modules. Decisão de produção depende da ADR e da infraestrutura real. Não substituir WordPress automaticamente.
- Não acessar administração, enviar formulários reais, alterar produção ou publicar sem autorização específica. Não criar imagens por IA ou marcas novas. Somente imagens oficiais verificadas.
- Não habilitar WhatsApp, redes sociais ou perfis pessoais sem destino confirmado. Não simular sucesso de formulário sem confirmação do backend.
- Componentes acessíveis, HTML semântico, foco visível, teclado e toque. Apenas um submenu aberto por vez. Escape e clique fora devem fechar.
- Não versionar segredos, dados pessoais de formulários, dependências ou builds. Não imprimir tokens. Dependências fixadas e lockfile obrigatório.
- Commits pequenos em Conventional Commits; main estável; branches feat/, fix/, docs/, refactor/. Sem merge de PR, force push, reset destrutivo ou reescrita de histórico sem aprovação.
- Execute lint, formatação, typecheck, testes pertinentes e build antes da entrega. Testes E2E devem usar apenas servidor local. Registre resultados reais e limites, sem declarar preservação completa por aparência.
- No Windows use npm.cmd; não altere a política de execução do sistema. Passe explicitamente o caminho do checkout com git -C quando necessário.

O trabalho paralelo deve ter propriedade explícita de arquivos; somente o agente principal registra commits.
