# CMS — serviços MFA com provedor criptográfico (03C.2B.3B.5B)

Estado: ensaio de integração, sem KMS real ou sessão administrativa.

A inscrição usa enrollMfa com createAuthorizedMfaSealer. A reserva local de publicação é confirmada primeiro; a autoridade separada confirma uma reserva de orçamento antes da cifra. As duas contagens são independentes, não precisam coincidir e não são revertidas por falha posterior. A publicação verifica novamente a versão e a identidade da chave. Não há retries.

A migration 010 fornece prepare_mfa_verification_keyed, função SECURITY DEFINER com search_path fixo. Ela reutiliza os locks e a validação do desafio da capacidade anterior, associa a versão imutável ao UUID do registro e recusa fator sem registro. O verificador recebe apenas a nova capacidade de preparação; a função antiga permanece para o proprietário e para chamada interna. Não é dado acesso direto a tabelas.

verifyMfaChallengeWithProvider entrega o contexto de conta, fator, versão e UUID ao provedor de decifragem. Recebe uma cópia exclusiva do segredo TOTP, valida a prova com relógio do banco, consome o desafio sob os locks existentes e limpa o segredo. Exige confirmação de COMMIT e trata falha de release como indisponibilidade. A resposta perdida pode corresponder a consumo já persistido; não devolver sucesso nem repetir automaticamente. O verificador legado com chave bruta continua exclusivamente para as regressões experimentais anteriores; não é o caminho autorizado para runtime.

A integração de ponta a ponta cria conta e fator em schema descartável, publica envelope após reservas em dois bancos, troca a chave ativa, verifica falha de provedor sem consumo, disputa o mesmo desafio em duas conexões e exige um único sucesso e replay recusado. O esquema de identidade é exercitado pelo proprietário experimental; os grants da migration são testados separadamente, e a autoridade usa seus logins restritos. Não há autenticação HTTP, sessão, conexão de produção ou KMS remoto. O teste não demonstra bloqueio observado da disputa nova, apenas resultados e estado final.

As operações remotas deverão ter limites de duração e cancelamento efetivo, protocolo de autorização no provedor e controle de operações em voo antes de integração real. A decifragem ainda ocorre sob locks do banco de identidade. O provedor de referência não preserva chaves após reinicialização. Backup, restauração, retenção e split brain continuam pendentes.

A [etapa 03C.2B.3B.5C](cms-mfa-provider-operations.md) acrescenta admissão limitada, deadline e solicitação de cancelamento locais. O ensaio passa a usar os serviços com essa fronteira.
