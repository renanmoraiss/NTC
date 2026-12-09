# Engenharia — persistência real do Payload (EA.6B)

Estado: integrada no PR #80, CI pós-merge 48331533031 aprovado. Reutiliza a PoC da fase 02A, seu lockfile, adaptador Payload 3.94.2 e migration versionada. Não muda SQL, conteúdo institucional, runtime do site, identidade ou proteção da main.

## Isolamento

O job CMS Foundation instala e audita as dependências como antes. O script de persistência exige Linux hospedado, CI e GitHub Actions explícitos, flag NTC_CMS_PERSISTENCE_CI=1 e nenhum argumento. Verifica a ausência de listener na porta 5432 e de .env experimental. Provisiona um contêiner próprio com a mesma imagem PostgreSQL 18.7 fixada por digest da EA.2, sem modo privilegiado nem bind mounts. O adaptador Node exige TCP, portanto, diferentemente do job de identidade com network none, esta PoC usa bridge Docker e publica exclusivamente 127.0.0.1:5432 no runner. O PostgreSQL escuta na interface interna do contêiner. Não constitui isolamento de rede contra processos privilegiados do runner ou outros contêineres na bridge; o runner hospedado é descartável e não usar este script em máquina local.

Gerar senhas independentes em memória, mascarar credenciais e URL, criar somente ntc_cms_poc com proprietário sem privilégios globais e revogar PUBLIC. Conferir a conexão e ACL por psql. Não escrever .env ou segredos no Git. Preservar o guard original de URL, push false e coleção fechada. Desativar telemetria da PoC. Cada comando Node recebe somente a URL experimental; a senha administrativa não é exportada. O trap remove contêiner e volume e registra o resultado, inclusive em falha tratável. Interrupção abrupta do runner pode impedir cleanup; não inferir aprovação.

## Evidência exigida

1. Aplicar a migration original pelo CLI do Payload, verificar nove tabelas e exatamente um registro de migration batch 1. Reexecutar migrate e migrate:status, conferir novamente o histórico.
2. Executar duas vezes o smoke original em processos independentes e verificar zero registros residuais.
3. Executar três novos processos Node: criar registro sintético, ler e atualizar esse registro em nova instância, ler a atualização e excluir em terceira instância. A criação, leitura, atualização e exclusão sem override devem ser recusadas; exigir erro de acesso ou registro inacessível (403/404), não erro genérico de conexão.
4. Verificar por conexão psql separada o estado persistido após cada processo, zero registros, contas e sessões no final e histórico da migration preservado.
5. Exigir saída zero dos comandos e cleanup bem-sucedido. Publicar somente o relatório textual com marcos fixos, SHA testado, ID e tentativa da execução, sem SQL, credenciais ou identificadores de fixtures. Retenção de 14 dias; preservar evidência parcial quando possível.

O gate consolidado passa a exigir seis IDs distintos de artefatos: os quatro anteriores, browser-evidence-windows-about e cms-persistence-evidence. O sucesso do job CMS é obrigatório. Os testes de configuração exigem os comandos originais, o novo runner e a publicação. Não modificar os testes de navegador, timeouts existentes, migrations ou lockfiles. Cada comando novo de persistência tem limite de 90 segundos e o job conserva seu limite de 15 minutos.

## Limites

O banco é sintético e vazio, não valida upgrade de dados reais, alta carga, MFA, integração HTTP do painel ou autorização de produção. O teste usa Local API com overrideAccess explícito somente nos registros sintéticos. A prova de conceito não é implantável. A EA.6C automatizará o painel HTTP; a EA.7 consolida a política. Exigir cinco jobs e seis artefatos no PR e na main antes de declarar homologação.
