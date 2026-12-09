# Engenharia — PostgreSQL descartável (EA.2)

Estado: implementação em homologação. Job adicional no workflow Quality; sem alteração de dependências npm, migrations ou runtime.

## Infraestrutura

Usar a imagem oficial PostgreSQL 18.7 Alpine 3.25, fixada pelo digest do manifesto linux/amd64. A versão corresponde à do ambiente Windows anteriormente validado, mas sistema operacional e locale não são idênticos. A imagem é exclusivamente de teste. A listagem pública do Docker Hub informa vulnerabilidades de componentes da imagem; o isolamento reduz exposição, não comprova ausência de vulnerabilidades. Não reutilizar a imagem em produção sem análise e política de atualização de imagens. A auditoria npm continua bloqueante e não equivale a auditoria de imagem.

O script scripts/ci/postgres-infrastructure.sh exige CI, GitHub Actions, runner hospedado Linux e autorização explícita NTC_POSTGRES_CI=1. Essas variáveis são uma proteção contra uso acidental, não uma prova criptográfica da origem. O Docker usa socket Unix local. Contêiner novo, rede none, sem publicação de portas, bind mounts ou modo privilegiado, com volume anônimo exclusivo. PostgreSQL escuta apenas 127.0.0.1:5432 dentro do contêiner; os clientes usam docker exec. Não conectar ao PostgreSQL do host.

Gerar duas senhas independentes de 32 bytes aleatórios no processo, mascará-las no CI e não persistir em arquivos, artefatos ou outputs. O administrador recebe a senha por ambiente do contêiner; o proprietário recebe via SQL por stdin. Operadores com acesso ao Docker continuam privilegiados e podem inspecionar o contêiner. Não imprimir docker inspect integral, logs SQL ou parâmetros sensíveis. Nenhum secret do repositório é necessário.

## Evidências

- Guard recusa modo desautorizado com exit 64 e bash -n verifica sintaxe.
- Inspecionar rede, modo privilegiado, portas, binds e volume antes de iniciar o contêiner.
- Verificar conexão TCP autenticada, versão exata, UTF8 e listen_addresses.
- Criar banco ntc_cms_identity_poc com proprietário homônimo sem privilégios administrativos e revogar PUBLIC. Verificar conexão real, propriedade, ausência de memberships e ausência do schema de identidade.
- Negar credencial administrativa usada como senha do proprietário e tentativa de criar role pelo proprietário.
- Remover somente o contêiner criado pelo script e seus volumes anônimos, também em falha tratável. Falha de limpeza reprova o job. Cancelamento abrupto pode impedir trap; o runner hospedado é descartável.

O job tem timeout de dez minutos. Nenhuma migration 001/002/003 é aplicada. A separação das roles de capacidade e os testes de concorrência serão executados em EA.3 e EA.4, respectivamente, mantendo os guards SQL atuais e sem mudar o runner local nesta fase. Não afirmar que a infraestrutura comprova segurança do CMS ou substitui os testes de banco ainda pendentes.

Referência de imagem: [manifesto oficial PostgreSQL 18.7 Alpine 3.25](https://hub.docker.com/layers/library/postgres/18.7-alpine3.25/images/sha256-21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272).
