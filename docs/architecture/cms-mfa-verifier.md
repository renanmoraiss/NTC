# CMS — verificador MFA transacional (03C.2B.2)

Estado: experimento, sem sessão, endpoint ou autorização de produção.

O token de desafio tem 256 bits aleatórios; o verificador SHA-256 usa domínio ntc:mfa:challenge:v1 separado de convites. Apenas o verificador segue ao banco. Contexto da conta, versão, fator, desafio e propósito vem do serviço confiável após prova primária (ainda não implementada). Não usar valores de requisição como prova de identidade.

O módulo recebe uma conexão exclusiva com interface query/release e provedor local síncrono de chaves. A transação READ COMMITTED trava conta, fator e desafio nessa ordem; usa relógio do PostgreSQL após locks, abre envelope AES-GCM autenticado, verifica TOTP e consome desafio e contador por meio da migration 005. A função de consumo revalida estado, versão, janela e expiração. Não aceitar contador externo. Retorna sucesso somente após COMMIT confirmado; em falha tenta rollback, descarta conexão em resultado de commit incerto ou rollback falho e não repete automaticamente. Não propaga diagnóstico bruto; limpeza de buffers é limitada às cópias controladas pelo módulo. Não registrar parâmetros, tokens, códigos, chaves ou envelopes.

A etapa [03C.2B.3A](cms-mfa-capabilities.md) restringe a leitura do envelope à função de preparação. O adaptador psql pertence exclusivamente ao harness de fixtures, não é driver de runtime. A próxima etapa deve implementar e homologar driver dedicado, fronteira de privilégio, prova primária, gestão de chaves (rotação, orçamento de nonce e recuperação), telemetria sanitizada e estratégia para commit indeterminado. Rate limiting, retenção, recuperação MFA, sessões e invalidação de credenciais continuam pendentes.

## Evidência

Oito testes Node e seis verificações integradas com PostgreSQL real: código, token e chave incorretos; rollback antes do commit; ativação por prova real; replay. Preservar cinco migrations, 34 grupos SQL, 15 rejeições, 20 cenários concorrentes e 20 bloqueios reais, seis jobs e sete artefatos. Os números novos são critérios até homologação.
