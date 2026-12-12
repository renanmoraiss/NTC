# Regras de manutenção — NTC / UNIFEI

O projeto é autônomo. Ler `README.md` e `docs/architecture/site-autonomo.md` antes de alterar código ou conteúdo.

- Não introduzir dependência de qualquer CMS, API, servidor, scripts, imagens, HTML, CSS ou fontes de outro site.
- `web/src/data/site-content.json` e `web/public/images/` são a fonte de publicação. Novos materiais devem ser incorporados localmente com autorização institucional verificável.
- Não reintroduzir coleta remota, importação de inventários históricos nem configurações que apontem para o site substituído.
- Não alterar biografias, notícias, dados técnicos, imagens ou logotipos sem evidência e autorização. Hospedagem local não equivale a titularidade dos direitos.
- Arquivos de teste em `web/tests/fixtures/` mantêm as rotas e os hashes das mídias do projeto. Atualizar com revisão explícita quando houver mudança aprovada.
- Acessibilidade: HTML semântico, teclado, contraste, foco visível, responsividade e testes E2E.
- Nunca habilitar contato ou rede social sem destino confirmado; o formulário atual apenas prepara e-mail.
- Sem segredos no Git, sem testes que acessem outras origens, sem ajustes de produção sem autorização.
- Antes de considerar a revisão local concluída, executar o Prettier fixado com npm run format:check após instalação pelo lockfile. Se indisponível, registrar a limitação, manter PR em draft e exigir o CI real; não tratar estimativa de estilo como aprovação.
- Commits pequenos e PRs revisáveis; não fazer merge, force push, reset destrutivo ou reescrita de histórico sem autorização.
- Seguir a [política de homologação automatizada](docs/architecture/engineering-ci.md). Exigir execução completa e aprovada do CI Linux, Windows, CMS Foundation, PostgreSQL infrastructure, CMS admin HTTP e Mandatory quality gate para o código e base revisados; testes locais complementam o CI quando o cenário ainda não está coberto. Não inferir CI verde se a conta bloquear runners, se houver falha, cancelamento, skip obrigatório ou resultado obsoleto. Exigir também os sete artefatos da política. O mantenedor permanece responsável pelas decisões de arquitetura e autorizou o agente a executar merges dos PRs deste desenvolvimento do CMS conforme a política, sem merge de Dependabot ou PRs não confirmados. Não alterar proteção da main ou fazer deploy sem autorização separada.

Para o desenvolvimento do CMS, seguir o [ADR 001 — Payload-first](docs/architecture/adr-001-payload-first.md), o [roadmap ativo](docs/architecture/ntc-cms-roadmap.md) e o [plano de transição](docs/architecture/cms-payload-first-transition.md). Não retomar a autoridade criptográfica experimental ou identidade paralela; preservar os gates atuais até substituição explícita e homologada. A independência do WordPress e a publicação institucional continuam sob as regras acima.
