# CMS — 03B.1 identidade nativa fechada

Estado: implementação experimental inicial do [ADR 001](adr-001-payload-first.md), sem integração HTTP, migration ou autorização de produção. Base: Payload e adaptador PostgreSQL 3.94.2, conforme manifesto fixado da foundation.

## Contrato

- Coleção autenticável única users, estratégia local nativa, sessões nativas e verificação de e-mail configuradas.
- API keys, GraphQL, painel e endpoints da coleção desabilitados. Access control nega operações administrativas e CRUD inclusive para um ator que declara papel privilegiado.
- Campos obrigatórios role (administrator, editor, author) e status (active, suspended); sem defaults privilegiados, sem cópia intencional para JWT e sem escrita permitida pelo access control de campo.
- Limites propostos no ADR: cinco tentativas de login, lock de quinze minutos e token de oito horas. A duração do token não comprova expiração absoluta de sessão, inatividade ou revogação.
- A matriz alvo recebe fatos revalidados no servidor, exige conta ativa e prova MFA e restringe autoria com igualdade estrita de identificadores. Não está ligada aos callbacks de acesso e não autentica o ator.

A configuração é uma fábrica independente, exercitada apenas por testes. Nenhuma opção de ambiente habilita seu uso no painel 02B. Não existe novo caminho HTTP nem operação de provisionamento nesta entrega. A Local API privilegiada do Payload pode contornar access control; não chamar essa API em nome de usuário sem overrideAccess: false e fronteira de confiança revisada. Endpoints desabilitados não provam que operações internas de primeiro usuário, login e recuperação estejam bloqueadas.

## Matriz alvo

- Administrator: gestão de contas, auditoria, rascunhos, revisão e publicação.
- Editor: rascunhos, revisão e publicação, sem gestão de contas.
- Author: criação, leitura, edição e submissão dos próprios rascunhos, sem publicação.

A matriz não implementa transições editoriais, atribuição de autoria no servidor ou proteção transacional do último administrador. Essas propriedades exigem implementação e testes próprios antes de permitir mutações.

## Evidência e continuidade

A preparação da foundation copia a fábrica e os novos testes para a instalação descartável, e o runner existente payload-framework.test.mjs importa a nova suíte. O teste usa buildConfig real para verificar a configuração sanitizada, sem inicializar conexão ou aplicar migrations. Os testes unitários da matriz cobrem papéis, autoria, conta suspensa, ausência de MFA e ação desconhecida. Nenhuma suíte anterior, workflow ou dependência é removida.

A homologação do PR depende do CI completo e das sete evidências vigentes. Esta etapa não demonstra login, verificação de e-mail, recuperação, refresh, revogação ou concorrência reais. O próximo incremento deve investigar operações nativas da versão fixada, implementar bootstrap controlado e migration revisável em banco descartável e demonstrar os fluxos reais, incluindo desativação de conta, proteção do último administrador e ausência de bypass. Nenhuma sessão de senha concede acesso administrativo pleno; MFA permanece bloqueio de produção.

## 03B.2A — prova nativa com PostgreSQL

A extensão de esquema é SQL explícito, exclusiva do banco descartável ntc_cms_poc do runner hospedado. É aplicada após todas as verificações históricas da foundation, em transação, sobre tabelas de usuários e sessões vazias. Não integra o catálogo de migrations, não habilita push automático e não é copiada para o painel 02B. Não é uma migration para bancos existentes.

A revisão do código da versão v3.94.2 confirma que registerFirstUserOperation usa criação privilegiada e autoverifica a primeira conta; portanto, manter endpoints e painel fechados até existir bootstrap controlado. A operação nativa de verificação usa o token oculto, limpa-o e marca o usuário como verificado. A estratégia JWT consulta a sessão persistida e logoutOperation remove a sessão correspondente. Referências fixadas:

- [Registro inicial](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/operations/registerFirstUser.ts)
- [Verificação de e-mail](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/operations/verifyEmail.ts)
- [Estratégia JWT](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/strategies/jwt.ts)
- [Logout](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/operations/logout.ts)

O teste native-auth-ci.mjs usa credencial aleatória efêmera e endereço sintético, desativa envio de e-mail e não publica tokens. A única criação privilegiada é a fixture fixa, sem parâmetros externos, após verificar que o banco não contém contas. O roteiro exige recusa de criação sem privilégio, segundo registro inicial, login antes da verificação, token inválido e repetição sequencial, senha incorreta, alteração de papel e leitura sem privilégio. Exige login e reconhecimento JWT reais, negação de acesso pleno por senha, logout e rejeição do token anterior. O runner confirma por SQL uma conta verificada, token de verificação nulo, zero sessões e preservação do histórico original; o contêiner e seu volume são removidos pelo trap existente.

Esta entrega não implementa bootstrap administrativo de produção, verificação por entrega de e-mail, concorrência de bootstrap ou verificação, recuperação de senha, refresh, suspensão com revogação ou proteção do último administrador. A prova é pela Local API e operações internas reais, não HTTP. A configuração continua fechada e não concede acesso pleno por senha. O próximo incremento deve tratar bootstrap transacional, migration definitiva e integração HTTP descartável; depois, transições de conta, recuperação e revogação com testes concorrentes. A aprovação depende do CI pré e pós-merge; o código da dependência revisado não substitui execução.

### Revisão após as falhas do PR #100

A execução 48905037107 falhou por delimitador PL/pgSQL incompleto. A execução 48905979456 passou a aplicar o SQL, mas falhou no provisionamento; o diagnóstico original não identificava a suboperação. A revisão do adaptador e das dependências fixadas to-snake-case 1.0.0, to-space-case 1.0.0 e to-no-case 1.0.2 identificou a coluna física incorreta: o campo _verificationToken é convertido em _verificationtoken, não _verification_token. Corrigir tanto a fixture quanto a consulta final; não alterar o contrato nativo.

A prova agora compara os nomes físicos de users e users_sessions derivados pelo adaptador com o catálogo PostgreSQL, incluindo tipos enum e nulabilidade obrigatória, antes de provisionar. O diagnóstico registra subetapa fixa e classes, SQLSTATE e status de uma lista fechada; não inclui mensagem, stack, parâmetros, registros ou tokens. Testes cobrem o delimitador, o nome físico e a filtragem de erro. A homologação ainda depende de execução real completa; a causa exata da segunda falha não ficou registrada nos logs antigos.

## 03B.2B — bootstrap transacional experimental

Base homologada: [PR #100](https://github.com/renanmoraiss/NTC-Website/pull/100), [CI pós-merge 48908672720](https://github.com/renanmoraiss/NTC-Website/actions/runs/48908672720). O novo serviço interno aceita exclusivamente credenciais sintéticas no runner descartável, com conexão validada e configuração nativa fechada. Não é comando de produção, não expõe rota e não usa registro inicial automático do Payload.

A tabela singleton ntc_identity_bootstrap representa apenas o consumo do bootstrap; não é fonte paralela de identidade. A transação em read committed bloqueia a linha com FOR UPDATE, recusa consumo prévio ou qualquer conta existente, cria a conta nativa não verificada com papel administrador e estado ativo e marca o consumo na mesma transação. O papel e estado são definidos pelo servidor. O identificador persistido não tem FK deliberadamente: excluir a conta não reabre bootstrap. A exclusão sintética no teste não é autorização de exclusão administrativa em produção.

O código do adaptador fixado usa sessões de transação indexadas por ID. A operação compartilha esse ID com a Local API; a chamada SQL exige a sessão ainda ativa e não usa fallback para conexão padrão. Como o commit do adaptador pode suprimir falhas, uma consulta independente confirma marcador e conta antes de retornar somente o ID. Falha de confirmação não dispara retry automático; investigar o estado persistido. Lock e statement timeout locais limitam espera nesta operação, não alteram timeouts dos jobs.

Referências fixadas: [beginTransaction](https://github.com/payloadcms/payload/blob/v3.94.2/packages/drizzle/src/transactions/beginTransaction.ts), [getTransaction](https://github.com/payloadcms/payload/blob/v3.94.2/packages/drizzle/src/utilities/getTransaction.ts), [commitTransaction](https://github.com/payloadcms/payload/blob/v3.94.2/packages/drizzle/src/transactions/commitTransaction.ts) e [createOperation](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/collections/operations/create.ts).

A prova no CI mantém 03B.2A integralmente, depois aplica SQL exclusivo do banco descartável. Recusa bootstrap com conta existente, rejeita entrada com papel extra, injeta erro após escrita nativa e confirma rollback por conexão independente. Dispara 50 chamadas com e-mails distintos em dois pools independentes e exige observar bloqueio PostgreSQL real antes de liberar o lock externo. Exige exatamente um vencedor, 49 recusas específicas, uma conta não verificada, nenhuma sessão, nenhuma transação residual, login recusado antes da verificação e consumo persistente mesmo após exclusão sintética. O runner confirma estado terminal, histórico de migration preservado e dez tabelas antes de descartar o banco. Nenhuma credencial ou token é retornado no relatório.

Limites: o lock coordena somente chamadores que respeitam o protocolo; Local API privilegiada ou escrita SQL direta fora da fronteira continua capaz de contorná-lo. Os endpoints seguem fechados. A SQL desta etapa é candidata de migration para teste, não migration definitiva de produção; não aplicar em bancos existentes. Privilégios de runtime e migration, recuperação institucional, auditoria, proteção do último administrador, verificação por e-mail real, MFA, integração HTTP e restauração permanecem pendentes. A homologação exige CI integral; não afirmar concorrência validada apenas pela revisão estática.

## 03B.2C.1 — fronteira HTTP nativa descartável

Base homologada: [PR #102](https://github.com/renanmoraiss/NTC-Website/pull/102), [CI push 48912539031](https://github.com/renanmoraiss/NTC-Website/actions/runs/48912539031). Esta primeira subdivisão de 03B.2C usa o handler HTTP oficial do Payload em transporte Node restrito ao loopback e porta efêmera. Não altera a aplicação Next.js 02B nem suas provas. A integração Next.js e o painel continuam pendentes.

A fábrica deriva a configuração nativa fechada, limita os endpoints sanitizados de users a POST login e logout e remove os endpoints de raiz. A fronteira de transporte aplica allowlist exata de método e caminho, exige Host e Origin locais, rejeita Authorization, forwarded headers selecionados, cross-site, overrides de método e query strings; aceita apenas JSON com forma prevista e limite de 4096 bytes no transporte. Não expõe CRUD, me, refresh, cadastro inicial, verificação, recuperação, unlock, GraphQL ou painel. Usa jwtOrder exclusivamente cookie e remove token das respostas nativas. A resposta externa retorna somente assurance password ou signedOut e o cookie nativo; erros são reduzidos a status e códigos fixos.

O cookie exclusivo ntc-native-ci-token tem HttpOnly, SameSite Strict, Path / e nenhum Domain. Secure=false é deliberado para HTTP loopback descartável; não é configuração de produção. HTTPS, Secure, política final de expiração, suspensão, revogação concorrente, MFA, proteção de abuso e integração com Next.js exigem prova posterior. Nenhuma sessão de senha concede acesso administrativo pleno. Guardas de ambiente não autenticam o runner nem substituem isolamento de infraestrutura. A configuração do Payload continua dependente da versão fixada e deve ser reavaliada a cada atualização.

A prova executa após 03B.2B em processo separado, com credencial aleatória efêmera e conta sintética privilegiada apenas para fixture. Confere allowlist após inicialização, recusa login não verificado, verifica e-mail pela Local API sem envio real, testa origens, headers, entrada e senha incorreta, realiza login HTTP nativo, confirma um registro de sessão no PostgreSQL, tenta acessar superfícies não permitidas com o cookie válido, confirma logout e rejeição de replay do cookie revogado. Exclui somente a fixture sintética e preserva o marcador de bootstrap consumido. Não usa token de produção, não testa concorrência de login/logout, não habilita me nem recuperação. A criação da fixture não é caminho de bootstrap operacional.

Referências fixadas: [handleEndpoints](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/utilities/handleEndpoints.ts), [sanitização de coleção](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/collections/config/sanitize.ts), [login](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/endpoints/login.ts), [logout](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/endpoints/logout.ts) e [extração JWT](https://github.com/payloadcms/payload/blob/v3.94.2/packages/payload/src/auth/extractJWT.ts). A operação me nativa usa leitura de coleção sem override; permanece fechada neste incremento para não afrouxar a política. Homologação real depende do CI completo pré e pós-merge.

## 03B.2C.2 — integração Next App Router descartável

Base homologada: [PR #103](https://github.com/renanmoraiss/NTC-Website/pull/103), [CI push 48914847975](https://github.com/renanmoraiss/NTC-Website/actions/runs/48914847975). A aplicação em experiments/cms-native-next é copiada para a instalação descartável da foundation e usa Next 16.4.6 com a fronteira HTTP 03B.2C.1 sem duplicar a autoridade de autenticação. Não altera o painel histórico 02B, o site público, o manifesto ou o lockfile. O novo servidor existe exclusivamente no runner autorizado, vinculado a 127.0.0.1:3201, após as provas anteriores. Não é modo de desenvolvimento local do mantenedor.

O App Router delega apenas POST /api/users/login e /api/users/logout à fronteira homologada. Exige Host e Origin locais e rejeita Authorization, Forwarded, overrides e cross-site. Next pode acrescentar X-Forwarded-Host, Proto e Port ao Request; aceita apenas valores locais esperados, remove esses campos antes da delegação e não os usa como prova de identidade. Não promete distinguir cabeçalhos sintetizados de cabeçalhos idênticos enviados pelo cliente. O adapter não aceita query strings nem caminhos alternativos apresentados ao handler. O corpo JSON é limitado durante leitura do stream e exige Content-Length coerente, sem transfer-encoding. A configuração é inicializada somente na primeira delegação e usa a conexão descartável validada, com cookie de escopo experimental. Nenhuma Server Action, página de login ou rota de painel funcional foi criada.

Os testes de guard são executados na suíte framework existente. A prova HTTP real usa processo Next separado e fixture sintética nativa criada por Local API; verifica login não verificado, e-mail verificado internamente, negações de origem, headers, tamanho, método e entrada, login com cookie HttpOnly/Strict e sessão real, ausência de acesso a painel/CRUD/bootstrap/refresh/recovery/GraphQL, logout, replay e estado SQL final. O script encerra o grupo de processos Next antes de remover o contêiner e confirma a porta livre. Preserva os testes 03B.2A, 03B.2B, 03B.2C.1 e 02B, workflows, timeouts existentes e sete artefatos.

Limites: prova por HTTP contra Next em modo dev, não teste de navegador, build de produção ou integração visual do painel. A política de cookies Secure/TLS, exposição de Server Actions, recuperação, suspensão, revogação concorrente e MFA ainda precisa de homologação específica antes de liberar administração. A próxima etapa pode avançar para gerenciamento de contas e sessões com a superfície fechada, após a aprovação pré e pós-merge. Não considerar esta entrega autorização de deploy.
