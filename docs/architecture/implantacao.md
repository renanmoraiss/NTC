# Plano de homologação, implantação e reversão

Data: 12/11/2026. Estado: planejamento inicial. **Nenhum ambiente remoto ou deploy é autorizado por este documento.** O briefing determina trabalho local nesta etapa e exige autorização expressa para produção. A arquitetura final permanece condicionada à [ADR 0001](0001-wordpress-integration.md).

## Ambiente local

O checkout e o build local servem para implementar e validar a interface. O WordPress público é consultado apenas para leitura; não é alvo de testes de carga, envios ou mutações. Não armazenar credenciais de produção. A aplicação deve permanecer identificável como versão em desenvolvimento e sem indexação como site oficial.

O CI inicial verifica código, formatação, tipos, testes, build, dependências e segredos conforme os scripts implementados. Não contém etapa de implantação automática. Uma aprovação de pull request ou um build bem-sucedido não é autorização de publicação.

## Preparar homologação quando autorizada

1. Confirmar responsável, hospedagem, região, acesso, custos, runtime e domínio de homologação; decidir a arquitetura de produção com a instituição.
2. Preparar conteúdo e serviços de teste sem dados pessoais reais. Se for necessária uma cópia do WordPress, obter autorização e procedimento de extração; desativar envio real e automações externas nessa cópia.
3. Restringir acesso ao ambiente, além de configurar `noindex`, `X-Robots-Tag` e robots adequados. Nenhuma dessas diretivas substitui autenticação.
4. Instalar a partir do lockfile e vincular o artefato ao commit exato. Segredos ficam na configuração protegida do ambiente.
5. Validar conteúdo, mídias, URLs, busca, paginação, galerias, CPT e shortcodes contra o inventário. Manter explícitas as páginas ainda sem correspondência.
6. Testar formulários usando destinatários de homologação autorizados; comprovar aceite, recebimento, erros, duplicatas e recuperação.
7. Executar regressão desktop/mobile, teclado, acessibilidade, SEO, performance e revisão de segurança. Registrar evidências, diferenças e aprovação institucional.

## Preparar produção somente após aprovação expressa

- Inventariar infraestrutura e registrar configuração atual de DNS, servidor, WordPress, banco, uploads, plugins, tema e integrações. Dados secretos devem ficar em armazenamento protegido, fora do Git.
- Criar backups consistentes e verificar restauração em ambiente isolado. Definir responsáveis, janela de mudança, critérios de aceite e duração de observação.
- Preservar permalinks. Qualquer mudança requer mapa de redirects permanentes revisado; evitar ciclos e perda de query strings relevantes.
- Revisar canonical, sitemap, robots, metadados e regras de cache. Liberar indexação somente na origem oficial aprovada.
- Confirmar contatos, marca, permissões de imagens, vínculo da equipe e comportamento de WhatsApp/redes sociais com os responsáveis.
- Definir monitoramento de erros, disponibilidade, falhas de integração e entrega de solicitações sem registrar conteúdo sensível.
- Publicar artefato identificado por commit, mantendo a versão anterior recuperável. Não executar merge ou publicação automática nesta primeira entrega.

## Reversão

Gatilhos propostos: perda de pedidos, regressão crítica de conteúdo/URLs, indisponibilidade persistente, falha de segurança ou decisão do responsável. Limites e janela devem ser aprovados antes da mudança.

Na alternativa headless, manter o frontend anterior e o WordPress recuperáveis, documentando como restaurar o encaminhamento do tráfego e invalidar caches. Na alternativa de tema, manter a versão anterior do tema e configurações associadas disponíveis. Em ambos os casos, testar o procedimento antes da publicação.

Não restaurar cegamente um backup antigo sobre conteúdo ou solicitações recebidos após a mudança. Registrar como reconciliar dados novos, preservar pedidos e evitar duplicidade antes de reverter banco ou armazenamento. Confirmar funcionamento do contato e das URLs após a reversão e registrar o incidente.

## Condições ainda abertas

Hospedagem e orçamento, ambiente de homologação, exportação autorizada, contratos de formulários, responsáveis operacionais, recuperação testada, paridade do acervo e aceite da coordenação. Consultar [pendências](../pendencias.md). Nenhuma etapa acima é apresentada como executada nesta primeira base local.
