# Engenharia — homologação automatizada (EA.1)

Política aprovada no PR #74, com CI pós-merge 48274403995 aprovado. EA.2 integrada no PR #75, CI pós-merge 48277755877 aprovado. EA.3 integrada no PR #76, CI pós-merge 48280854879 aprovado. EA.4 integrada no PR #77, CI pós-merge 48317072393 aprovado. EA.5 integrada no PR #78, CI pós-merge 48321618316 aprovado. EA.6A integrada no PR #79, CI pós-merge 48327521646 aprovado. EA.6B integrada no PR #80, CI pós-merge 48331533031 aprovado. EA.6C acrescenta o job administrativo HTTP; depende da homologação desta entrega. Não altera a publicação oficial nem autoriza merge automático.

## Decisão e cobertura

O CI existente já executa check, build, audit:policy e a suíte Playwright nos runners hospedados Linux e Windows. CMS Foundation roda a instalação isolada, auditoria, testes do ambiente integração real com o Payload sem banco e persistência real. CMS admin HTTP prepara e testa o painel experimental em banco separado. A duplicação de comandos pesados no computador pessoal deixa de ser obrigatória quando a execução remota fornece evidência equivalente e completa.

| Job obrigatório                             | Evidência                                       |
| ------------------------------------------- | ----------------------------------------------- |
| quality                                     | Check, build, auditoria e Playwright Linux      |
| Navigation and browser regression (Windows) | Check, build, auditoria e Playwright Windows    |
| CMS foundation (Linux)                      | Instalação, auditoria, testes e Payload isolado |
| PostgreSQL infrastructure (Linux)           | Provisionamento, migrations, SQL e concorrência |

A regressão de navegador usa zero retries automáticos em ambos os sistemas e localmente. A repetição intencional de cinco execuções de Parceiros permanece; acrescentar cinco execuções de Quem Somos no Windows, preservando evidências separadas. Preservar o relatório principal Windows antes da repetição e publicar a evidência adicional separadamente, inclusive em falha. Preservar o relatório de Parceiros antes da repetição de Quem Somos. Os artefatos de navegador têm retenção de 14 dias; não incluir credenciais ou dados reais.

## Critério de aprovação

- Registrar URL da execução, commit do PR, base revisada, conclusão dos jobs e contagem das suítes. Conferir se os resultados correspondem ao código proposto e à base atual (não confundir SHA de head do PR com o merge sintético testado pelo evento pull_request).
- Exigir os cinco jobs de validação e o Mandatory quality gate concluídos com success, etapas e suítes previstas executadas sem falhas ou skips não justificados. Não aceitar execução cancelada, neutral, em andamento, bloqueada por cobrança ou desatualizada. Se a base ou o head mudar, revalidar a combinação atual.
- Investigar falhas intermitentes, preservar evidências e registrar motivo de qualquer nova execução. Uma reexecução verde não apaga a falha anterior. Não aumentar timeouts, retirar testes ou tolerar vulnerabilidades para obter aprovação.
- O mantenedor revisa o diff, as evidências, a documentação e faz o merge. Conferir o CI do commit efetivo na main depois do merge. Não alterar regras de proteção do repositório nesta entrega; a política é um critério de revisão, não uma garantia de enforcement pelo GitHub.
- Se o CI não oferecer evidência equivalente, manter os comandos Windows descritos no README e exigir os testes específicos do cenário. Se runners estiverem indisponíveis, não substituir silenciosamente checks obrigatórios por execução parcial nem declarar CI aprovado.

## Cobertura ainda não automatizada

EA.3 incorpora migrations 001/002/003 e seus testes SQL, incluindo privilégios, no PostgreSQL descartável Linux. A equivalência remota dessas rotinas foi validada; não substitui cenários específicos de Windows ou logins reais das futuras roles de runtime. EA.4 incorporou e homologou os 12 cenários concorrentes em PostgreSQL real. EA.6B homologou migrations e persistência real do Payload. EA.6C incorpora os smoke tests HTTP do painel e autenticação sintética; a equivalência depende da homologação. Até a incorporação e validação desses testes no CI, manter os procedimentos locais documentados para alterações que os afetem. Validação visual, institucional e publicação permanecem decisões humanas. Não usar banco, senhas, e-mails ou contas de produção.

## Próximas entregas

1. EA.2: [infraestrutura PostgreSQL descartável](engineering-postgres-ci.md), integrada no PR #75.
2. EA.3: [migrations e testes SQL automatizados](engineering-postgres-migrations.md), integrada no PR #76.
3. EA.4: [concorrência automatizada](engineering-postgres-concurrency.md), integrada no PR #77.
4. EA.5: [evidências estruturadas PostgreSQL](engineering-postgres-evidence.md), integrada no PR #78.
5. EA.6: [gate consolidado](engineering-quality-gate.md) (EA.6A, integrada no PR #79), [persistência do Payload](engineering-payload-persistence.md) (EA.6B, integrada no PR #80) e [HTTP](engineering-cms-admin-http.md) (EA.6C, em homologação); revisar proteção da main com autorização do mantenedor.
6. EA.7: revisar a política após demonstrar equivalência da cobertura PostgreSQL e HTTP.

Nenhuma etapa reduz requisitos de segurança, modifica o site público ou permite deploy. A aprovação desta política não equivale à conclusão das etapas futuras.
