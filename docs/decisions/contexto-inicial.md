# Contexto inicial e decisões

## 12/11/2026 — início do histórico

- Workspace inspecionado e encontrado vazio. Nenhum código legado ou arquivo V3.1 encontrado.
- O usuário informou que a direção visual V3.1 já havia sido aprovada. Registrada como contexto recebido hoje, sem fabricar commits retroativos ou aprovação da nova implementação.
- Iniciado repositório Git novo com branch main antes de escrever a aplicação.
- Desenvolvimento local independente com Next.js autorizado no briefing; produção e substituição do WordPress continuam sem decisão.
- Conexão GitHub autenticada; CLI ausente. Remoto não criado sem confirmação do proprietário/nome, conforme seção 6.1 do briefing.
- Sites usado apenas como orientação de implementação local; registro, hospedagem e publicação não fazem parte desta etapa.

## 12/11/2026 — execução desta base

- O usuário confirmou `renanmoraiss/NTC-Website` como destino. A API confirmou repositório privado e vazio. O Git Credential Manager forneceu acesso da conta correta; a conexão de aplicativo disponível inicialmente era `viacifra` e não tinha acesso ao destino.
- Primeiro commit `359c6bc` criado antes da aplicação; marco de auditoria `03c5016` enviado separadamente. Histórico real, sem retroatividade. Branch de trabalho: `feat/frontend-foundation`; sem merge automático.
- Next.js local adotado provisoriamente. A auditoria comprovou dependências WordPress de CPT, shortcodes e duas famílias de formulários. Produção continua pendente da ADR e aprovação.
- Navegação mantém os 16 destinos principais, encaminhando páginas ainda não migradas para o original. Home/Contato locais são uma base parcial explicitamente identificada.
- WhatsApp e redes sociais não habilitados por ausência de destinos oficiais confirmados; nenhum número inferido a partir do telefone fixo.
- Validação local: lint, formatação, TypeScript, 14 testes unitários/integração, build e 14 testes de navegador passaram. Capturas revisadas após aguardar carregamento das imagens. Auditoria npm ficou sem alertas após correção transitiva documentada.

## 13/11/2026 — arquivos gerados do Next.js

- A conferência após uso em desenvolvimento identificou apenas `next-env.d.ts` com caminhos alterados automaticamente de `.next/types` para `.next/dev/types`.
- O arquivo passa a ser ignorado e removido apenas do índice Git, mantendo a cópia local. Os comandos Next regeneram as declarações; não há alteração na aplicação ou no conteúdo institucional.
