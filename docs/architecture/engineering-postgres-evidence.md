# Engenharia — evidências PostgreSQL (EA.5)

Estado: integrada no PR #78, CI pós-merge 48321618316 aprovado. Escopo restrito ao job PostgreSQL infrastructure (Linux), sem alterar SQL, fixtures, timeouts, dependências, imagem ou runtime. Os relatórios de navegador continuam separados; o resultado deste relatório não representa aprovação do workflow inteiro.

## Contrato

O script registra marcos fixos em arquivo temporário do runner, somente após as verificações correspondentes passarem. São 14 marcos, incluindo isolamento, versão e autenticação, ACL, migrations com rejeições e rollbacks, concorrência, integridade e descarte. O cleanup é registrado apenas depois de remover o contêiner e volumes. Um prefixo incompleto pode terminar em cleanup quando a execução falha.

Uma etapa posterior, sempre executada quando o runner permitir, gera report.json (schemaVersion 1), report.md e resumo GitHub Actions. O relatório contém repositório, evento, SHA efetivamente testado, head/base do PR quando aplicável, ID e tentativa da execução, versão Node e versão PostgreSQL confirmada. Em pull_request, o SHA testado pode ser o merge sintético. Em push, head/base do PR são nulos.

Os contadores representam somente grupos integralmente confirmados: migrations, 22 grupos SQL, nove rejeições esperadas, três verificações de estado e 12 cenários/locks. Uma migration parcialmente executada não incrementa o contador. Status not-confirmed não significa que a etapa falhou, nem que passou.

## Falhas e privacidade

O resultado considera steps.postgres-execution.outcome. Journal fora da sequência ou sucesso sem todos os marcos reprova a etapa de relatório com status invalid. Falha, skip e cancelamento não viram sucesso. Se o job falhar antes da execução do PostgreSQL, o relatório pode registrar ausência de marcos. Se setup Node, checkout ou runner estiver indisponível, o relatório pode não ser produzido. Cancelamento abrupto ou timeout global pode impedir a execução de etapas always; ausência de artefato não é aprovação.

Somente IDs e textos predefinidos, contagens, versões e metadados validados são serializados. Não copiar journal bruto, ambiente integral, consultas SQL, stdout/stderr, IDs de contêiner, senhas, tokens ou fixtures. Diagnósticos detalhados continuam nos logs de CI sujeitos aos controles de mascaramento existentes; o relatório não garante que logs arbitrários sejam livres de segredos.

Publicar exclusivamente os dois arquivos de relatório, com retenção de 14 dias e erro se não houver arquivos. Não incluir diretórios amplos ou dados do volume. O relatório não é assinatura criptográfica nem prova independente de código malicioso; revisar logs, commit, base e todos os quatro jobs continua obrigatório.

## Validação

Sete testes unitários verificam sucesso completo, falhas parciais, ausência de cleanup, journal inválido, skip/cancelamento, push e metadados inválidos, incluindo não propagação de texto arbitrário. Um teste de configuração exige geração e publicação em falha. O job PostgreSQL executa os testes do relatório antes do provisionamento, sem instalação npm adicional.

A homologação inicial exige verificar o artefato e o resumo da execução real, além dos quatro jobs. Testes de falhas simuladas do gerador não equivalem a um cancelamento real do runner. HTTP, persistência Payload, consolidação final e revisão de proteções permanecem entregas posteriores.
