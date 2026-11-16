# Relatório da primeira execução — 12/11/2026

Entrega: fundação local, inventário inicial e arquitetura provisória. **Não é conclusão da modernização completa nem autorização de publicação.**

## Diagnóstico e implementação

Workspace inicialmente vazio. Node 24.21.0, npm 11.19.0 e Git 2.55.0.windows.5 verificados. PowerShell bloqueia npm.ps1; npm.cmd funciona sem mudar a política do Windows. GitHub CLI ausente; transporte Git e API autenticados pelo gerenciador de credenciais foram utilizados sem revelar tokens.

Inventário público: 83 URLs em nove sitemaps, 17 páginas, 24 posts, 210 mídias e sete formulários. Matriz de 87 linhas inclui quatro rotas complementares. Seis imagens oficiais foram preservadas com hashes SHA256. Esses números não comprovam completude do CMS ou migração integral.

Implementados: workspace npm, Next 16.4.6/React 19.3.1, App Router, TypeScript strict, CSS Modules, tokens visuais, cabeçalho/rodapé com marcas oficiais, menu exclusivo desktop/mobile, Home com textos transcritos, contato com encaminhamento ao formulário específico, 404/erro, CSP e bloqueio de indexação. Sem envio fictício, CMS substituto ou fotografias sintéticas.

## Validação local executada

| Comando / evidência                                       | Resultado                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `npm.cmd install`                                         | Instalação concluída; lockfile gerado. Downloads iniciais tiveram repetição e levaram 24 minutos |
| `npm.cmd run check`                                       | ESLint, Prettier, TypeScript, testes e verificação de segredos passaram                          |
| `npm.cmd test`                                            | 14 testes em dois arquivos passaram                                                              |
| `npm.cmd run build`                                       | Build Next de produção concluído; Home/Contato dinâmicos, robots estático                        |
| `npm.cmd run test:e2e`                                    | 14 testes Chromium passaram em 53,6 segundos                                                     |
| `npm.cmd run test:e2e --workspace web -- --grep capturas` | Capturas refeitas após aguardar imagens lazy; teste passou                                       |
| `npm.cmd update minimatch`                                | Atualização direcionada aplicada; auditoria integrada reportou zero vulnerabilidades             |
| `npm.cmd ls --depth=0`                                    | Dependências diretas instaladas sem conflito reportado                                           |
| `git diff --check`                                        | Sem erros de whitespace; Git normaliza CRLF da matriz CSV para LF                                |

O scanner de padrões inspecionou os arquivos disponíveis sem achados; isso não certifica ausência de todo segredo. ESLint 9 permanece com risco de fim de suporte por restrição do preset/plugin React, registrado em P11. O override minimatch deve ser removido quando o parser aceitar a versão corrigida.

## Cobertura e evidências visuais

- Navegação: exclusividade, clique externo, Escape com foco, Tab, abertura mobile e navegação Home/Contato.
- Layout: Home e Contato sem rolagem horizontal em 320, 375, 390, 430, 600, 768, 1024 e 1440px.
- Acessibilidade: axe sem violações detectadas nas páginas e menus testados em desktop/mobile, regras WCAG2 A/AA e2.1 AA. Não equivale a certificação ou revisão manual completa.
- Segurança: headers, noindex/robots, nonce distinto por resposta, CSP sem unsafe-eval em produção e menu hidratado sem erros de console no cenário testado.
- Preservação: parágrafos da Home contra snapshot, 16 destinos contra sitemap e integridade binária dos assets. Não cobre o acervo inteiro.
- Capturas locais revisadas: `artifacts/home-desktop.png` e `artifacts/home-mobile.png`. Artefatos não versionados; CI publica suas próprias evidências. Não há baseline V3.1 aprovada para comparar.

## Versionamento e CI

Repositório privado: https://github.com/renanmoraiss/NTC-Website. Branch: `feat/frontend-foundation`. Commits por marco; `main` mantém a fundação inicial até revisão. A workflow `Quality` executa instalação reproduzível, check, build, audit e E2E; não executa deploy. O estado remoto e a URL do PR devem ser consultados no GitHub; resultados locais não são apresentados como execução remota.

## Pendências e sequência

Consultar `docs/pendencias.md` e a matriz. Prioridades: obter referência V3.1 e dados da hospedagem; conciliar inventário público com exportação autorizada; fechar a ADR de produção; migrar integralmente Home e páginas internas; integrar os sete formulários em homologação autorizada; validar equipe, perfis e WhatsApp. Acesso administrativo, envios reais, merge e implantação não foram realizados.

Comandos completos de desenvolvimento, testes e VS Code no README. Os servidores de testes são encerrados pelo Playwright ao terminar.
