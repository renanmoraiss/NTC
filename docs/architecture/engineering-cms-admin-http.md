# Engenharia — painel administrativo HTTP (EA.6C)

Estado: implementação em homologação. Job CMS admin HTTP (Linux) separado, com instalação estrita do manifesto e lockfile existentes e auditoria sem exceções. Não integrar o painel ao site nem autorizar deploy.

## Ambiente

Preservar o modo local e acrescentar modo explícito NTC_CMS_ADMIN_HTTP_CI=1 somente com CI=true, GITHUB_ACTIONS=true, RUNNER_ENVIRONMENT=github-hosted e RUNNER_OS=Linux. Vercel permanece recusada. As verificações de ambiente são guards contra uso acidental, não autenticação da origem do processo. URL, segredo, Host, Origin, X-Forwarded-Host, Sec-Fetch-Site e mutações de mesma origem mantêm as restrições anteriores. Nenhum teste altera a autenticação definitiva da fase 03.

Provisionar PostgreSQL 18.7 com o digest já revisado, contêiner e volume próprios, publicação 127.0.0.1:5432, role ntc_cms_admin_poc e ACL restrita. Diferentemente do job de identidade, bridge é necessária para a conexão Node; não é isolamento contra outros processos privilegiados. Recusar porta ocupada e arquivo .env. Gerar credenciais e segredo sintéticos em memória, mascará-los e não publicar logs brutos. Aplicar migration original via CLI autorizado, conferir nove tabelas e histórico, gerar import map e tipos. Criar uma conta de teste por Local API em banco comprovadamente vazio, sem credenciais institucionais.

Iniciar o wrapper original do Next.js em grupo de processos próprio, verificar bind 127.0.0.1:3200 e executar os 13 smoke tests HTTP originais com seus timeouts inalterados. A primeira requisição pode compilar a rota. Limitar os comandos de CLI a 90 segundos e cada suíte HTTP a 300 segundos; job novo com limite de 20 minutos.

## Autenticação nativa experimental

A suíte adicional verifica renderização HTML da rota /admin/login, recusa de senha incorreta, login REST real, cookie HttpOnly, reconhecimento de sessão via /api/users/me, negação de leitura da coleção fechada mesmo autenticado, logout e rejeição do cookie anterior. Não seguir redirects externos nem imprimir cookies, tokens, corpos de resposta ou senhas nos relatórios. Verificar por psql que a conta sintética única permanece, sem probes nem sessões. Remover processos do servidor, contêiner e volume no trap; falha de limpeza reprova o job. Cancelamento abrupto pode impedir cleanup, portanto ausência de evidência não aprova.

O relatório contém somente marcos fixos, SHA testado, run ID e tentativa. Preservar evidência parcial em falha tratável, retenção 14 dias. O gate exige os cinco jobs de validação e sete IDs de artefatos distintos, incluindo cms-admin-http-evidence. Três testes adicionais de ambiente e dois de configuração protegem a integração.

## Limites

Teste HTTP real, não teste visual do painel com navegador. Não testa cadastro nativo de primeiro usuário, recuperação de senha, renovação, múltiplos dispositivos, MFA, RBAC definitivo ou segurança de produção. Não modificar migrations, dependências, configuração do domínio ou proteção da main. Exigir seis jobs completos no PR e pós-merge. EA.7 consolida a política após homologação.
