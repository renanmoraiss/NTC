# CMS — capacidades MFA (03C.2B.3A)

Estado: experimento, sem credenciais de runtime.

## Matriz

| Capacidade NOLOGIN            | Operações concedidas            |
| ----------------------------- | ------------------------------- |
| ntc_cms_identity_issuer_poc   | Emitir e revogar convites       |
| ntc_cms_identity_consumer_poc | Consumir convite                |
| ntc_cms_mfa_issuer_poc        | Emitir desafio MFA              |
| ntc_cms_mfa_verifier_poc      | Preparar e consumir desafio MFA |

Sem acesso direto a tabelas ou sequências, sem DDL no schema, sem membership, CONNECT, TEMP ou grant option. Funções autorizadas são SECURITY DEFINER de proprietário não superusuário com search_path fixo e nomes qualificados. As primitivas de inscrição, revogação e aceitação de contador permanecem internas. A migration 006 é restrita ao banco experimental vazio e ao operador administrativo.

A preparação trava conta, fator e desafio, revalida contexto, propósito, estado e expiração e retorna apenas envelope cifrado e relógio do banco. O módulo Node usa essa função e mantém a mesma conexão até o consumo e commit. O SQL não verifica HMAC: a capacidade verificadora é confiável e pode fornecer contador diretamente. Não conceder essa capacidade a clientes, frontend, Payload ou componente não confiável. A capacidade emissora também pressupõe autorização primária confiável; UUID e versão não autenticam um usuário.

## Evidências e limites

Sete grupos SQL adicionais simulam as identidades efetivas com SESSION AUTHORIZATION dentro de uma transação administrativa descartável. A matriz verifica ACL das quatro roles e funções; a suíte integrada usa o corpo exato da função em schema isolado como proprietário, não login da capacidade. Não confundir com teste de credenciais ou prova de isolamento de serviço em produção.

Critérios: seis migrations, 41 grupos SQL, 18 rejeições, 20 cenários concorrentes e bloqueios, seis integrações criptográficas, seis jobs e sete artefatos. Nenhum requisito anterior removido.

A etapa [03C.2B.3B.1](cms-mfa-key-registry.md) introduz o registro de versões e o orçamento de usos. O provedor, a integração da reserva com a cifragem e a recuperação serão tratados separadamente. Driver dedicado, credenciais reais, autenticação primária, rate limiting, sessões e auditoria permanecem pendentes. Não alterar fatores existentes nem conectar ao painel.
