# Engenharia — gate consolidado (EA.6A)

Estado: integrada no PR #79, CI pós-merge 48327521646 aprovado. Primeira entrega da EA.6. Sem alterações de runtime, migrations, dependências, imagem, DNS ou permissões do repositório.

## Contrato do gate

Na entrega original EA.6A, o job Mandatory quality gate dependia de quality, windows-e2e, cms-foundation e postgres-infrastructure. Executa após todos, inclusive quando houver falha, se o runner permitir. Exigia resultado success de cada dependência e quatro IDs de artefatos distintos, retornados pelas respectivas etapas de upload da mesma execução: browser-evidence, browser-evidence-windows, browser-evidence-windows-partners e postgres-evidence.

IDs ausentes, inválidos ou duplicados reprovam o gate. Falha, cancelamento, skip ou resultado desconhecido de qualquer job também reprova. O resumo do gate registra nomes fixos e estados confirmados, não imprime valores arbitrários. Um cancelamento global pode impedir o gate; não aceitar ausência de resultado como aprovação.

## Conteúdo da evidência PostgreSQL

Após gerar o relatório em execução bem-sucedida e antes do upload, conferir report.json e report.md byte a byte contra o contrato esperado de sucesso, reconstruído a partir dos metadados da execução atual e dos marcos completos. Não usar o journal ou os campos dos relatórios para definir a expectativa. Exigir versão, SHA testado, evento, head/base quando aplicáveis, tentativa, todos os marcos e contadores. Rejeitar alterações, campos adicionais ou ausência de arquivos. Não reproduzir conteúdo divergente em erros.

A etapa de upload continua always para preservar evidência em falhas. Um relatório de falha não deve ser convertido em sucesso; a etapa de validação do conteúdo completo é executada somente se as etapas anteriores passarem. O job PostgreSQL reprovado bloqueia o gate mesmo se o artefato de falha for publicado.

O gate verifica o retorno do upload, não baixa nem revalida os ZIPs de navegador. O contrato PostgreSQL usa o mesmo gerador de esquema e não constitui atestação criptográfica ou verificação independente contra código malicioso. Os logs e revisão humana continuam obrigatórios.

## Proteção da main

Na revisão inicial da EA.6A, a API do GitHub indicou protected=false e required_status_checks desativado na main. Não alterar proteção ou rulesets nesta entrega. Um gate vermelho, por si só, não bloqueia tecnicamente um merge sem regra de proteção. Após homologar, revisar com o mantenedor a disponibilidade de exigir Mandatory quality gate e os demais checks, sem auto-merge. A aprovação e o merge eram humanos nesta entrega histórica. A delegação posterior de merges do CMS ao agente, autorizada pelo mantenedor, segue a [política consolidada atual](engineering-ci.md); não modifica as proteções administrativas do repositório.

## Validação e próximos passos

Cinco testes unitários do gate, quatro do verificador de relatórios e dois testes de configuração complementam as suítes existentes. A EA.6A exigia cinco jobs completos. A [EA.6B](engineering-payload-persistence.md) acrescentou persistência e dois IDs obrigatórios; a [EA.6C](engineering-cms-admin-http.md) acrescentou o job HTTP e mais um ID. O contrato atual exige cinco dependências, seis jobs no total e sete artefatos, conforme a [política consolidada](engineering-ci.md).
