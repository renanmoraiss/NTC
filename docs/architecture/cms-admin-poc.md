# CMS Foundation — painel administrativo experimental (02B)

Estado: fase 02B integrada pela PR #61; CI pós-merge aprovado. A [EA.6C](engineering-cms-admin-http.md) homologou a reprodução independente em Linux, os 13 smoke tests HTTP e o fluxo nativo de autenticação (PR #81). Não autorizado para deploy.

## Decisão e limites

Reutilizar o manifesto e lockfile aprovados na fase 02A e a migration inicial, em uma aplicação Next.js separada em `.local/cms-admin`. A separação é temporária para validação; a arquitetura alvo continua um monólito modular. Nenhuma rota, dependência ou conteúdo é introduzido em `web`.

As rotas e o layout seguem o [template blank do Payload v3.94.2](<https://github.com/payloadcms/payload/tree/v3.94.2/templates/blank/src/app/(payload)>), adaptados para JavaScript para não alterar a árvore de dependências nesta etapa. O import map inicial usa CollectionCards do template. GraphQL permanece desabilitado. Não há editor rico, uploads, conteúdo real ou integração editorial.

O painel usa o usuário padrão do Payload nesta experiência. A autenticação definitiva, RBAC, MFA, controle de sessões, auditoria, CSP administrativa e proteção contra abuso pertencem às fases seguintes. Não usar contas, senhas ou dados institucionais. O adaptador padrão de e-mail pode escrever mensagens no console; não testar recuperação de senha com dados reais.

## Isolamento

- Flag explícita, recusa de CI não autorizado e Vercel e segredo local persistente de 32 bytes aleatórios, hexadecimal.
- Servidor de desenvolvimento vinculado a 127.0.0.1:3200; não expor por túnel, proxy externo ou rede.
- Banco e role exclusivos `ntc_cms_admin_poc`, nunca o banco da 02A ou outro projeto. Reutilização do esquema deve ser confirmada por migration e smoke; a equivalência remota cobre o cenário descartável homologado.
- Verificação de Host, Origin e requisições cross-site no proxy do Next; mutações exigem origem exata. É defesa adicional, não uma barreira contra outros processos locais nem substituto de autenticação.
- Noindex, no-store nas respostas do proxy, proteção contra framing. A política CSP do site não é modificada.
- Coleção sintética continua negando CRUD sem autorização interna. O fluxo nativo de primeiro usuário permanece experimental; a EA.6C usa fixture por Local API em banco descartável, sem testar bootstrap HTTP.

## Preparar a aplicação

A partir da raiz:

```powershell
node scripts/prepare-cms-admin.mjs
Set-Location -LiteralPath .local/cms-admin
npm.cmd ci --engine-strict --strict-peer-deps --strict-allow-scripts --workspaces=false
npm.cmd audit --audit-level=info
npm.cmd install-scripts ls
npm.cmd test
```

Interromper ao primeiro erro. Não regenerar o lockfile nem permitir scripts adicionais sem revisão. O preparador não sobrescreve uma instalação existente.

## Preparar o banco

No PostgreSQL local, como administrador, criar um banco novo e exclusivo:

```sql
CREATE ROLE ntc_cms_admin_poc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
```

Definir senha nova via `\password ntc_cms_admin_poc` no psql. Depois:

```sql
CREATE DATABASE ntc_cms_admin_poc OWNER ntc_cms_admin_poc;
REVOKE ALL ON DATABASE ntc_cms_admin_poc FROM PUBLIC;
```

Não sobrescrever role ou banco existente. Criar `.env` somente na pasta experimental com a flag, URL do novo banco (senha codificada para URL) e segredo aleatório persistente. Gerar o segredo por `randomBytes(32).toString('hex')`, sem publicá-lo ou enviá-lo. Não copiar o .env da fase 02A.

```powershell
npm.cmd run migrate
npm.cmd run migrate:status
npm.cmd run generate:importmap
npm.cmd run generate:types
npm.cmd run dev
```

Abrir http://127.0.0.1:3200/admin. A primeira validação deve confirmar a tela nativa de inicialização, sem cadastrar usuário ainda. O painel pode exigir ajustes de compatibilidade antes dessa validação.

## Critérios de aceitação

Instalação estrita e auditoria limpa; migration inicial em banco vazio sem push automático; renderização do painel; criação controlada de conta sintética e login/logout; leitura negada a anônimos e requisições de outras origens bloqueadas; persistência do login conforme comportamento nativo; testes de isolamento e regressão do site. Nenhum teste de navegador ou banco desta etapa deve ser marcado como aprovado sem execução real.

## Pendência de segurança da 02A

O manifesto compartilhado utiliza DOMPurify 3.5.0, após o bloqueio de GHSA-hrxw-jjj6-2g2j no CI. A atualização pontual foi aprovada no Windows e os três jobs do PR #60 e da main passaram. Manter a auditoria sem exceções.

## Evidências locais da fase 02B

- Instalação estrita com 277 pacotes e auditoria sem vulnerabilidades reportadas.
- 25 testes unitários aprovados.
- Migration inicial aplicada em banco administrativo exclusivo.
- Geração do import map e dos tipos validada.
- Painel Next.js e Payload renderizado com Turbopack no Windows.
- Criação de usuário experimental, login, logout e persistência após atualização da página validados.
- 13 testes HTTP de acesso anônimo, origem, host e cabeçalhos aprovados.

O CLI utiliza PAYLOAD_CONFIG_PATH explícito para evitar a descoberta automática baseada em tsconfig.json. A configuração usa caminhos resolvidos a partir do diretório de execução para compatibilidade com Turbopack.

Para investigação ou validação local complementar, mantenha o painel em execução e execute, na raiz do repositório:

```powershell
npm.cmd run test:cms-admin:http
```

A validação não equivale à homologação de segurança para produção. MFA, RBAC, revogação de sessões e proteção contra abuso permanecem pendentes.
