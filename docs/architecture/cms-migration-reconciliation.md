# Fase 05 — preparação da reconciliação local

Base main f3a57f4fc31d5df262c2214e2eb92f6a058c43eb, PR #114. Homologação pós-merge bloqueada por faturamento: cinco jobs e sete artefatos presentes, gate não iniciado. Não integrar esta entrega enquanto a política vigente não for cumprida ou formalmente revisada. Sem contratação, mudança de workflow ou proteção.

O inventário é somente leitura, sem rede, escrita no banco, publicação ou alterações às fontes. readyForImport permanece false. Chaves de equipamento usam laboratório e número de item; recursos comuns têm namespace próprio. Software conserva nome original como identidade provisória, não slug definitivo. Índices dos caminhos de origem são referências de diagnóstico, não IDs de persistência.

## Execução

Na raiz com Node 24:

```powershell
node --test experiments/cms-migration/reconciliation.test.mjs
node experiments/cms-migration/reconciliation-cli.mjs
```

A saída JSON conserva referências originais para revisão local; não publicar indiscriminadamente. Código zero indica geração do relatório, não aprovação de importação. A triagem de links distingue HTTPS pendente de validação completa e links incompatíveis. Não altera destino. O manifesto é conferido por metadados, não por hash dos binários. Direitos, acessibilidade e formulários exigem revisão.

## Evidência e limites

Seis cenários executados com as mesmas funções em ambiente JavaScript isolado, sem dependências. Inventário real: {"pages":14,"posts":18,"forms":6,"links":309,"images":107,"categories":3,"manifest":139}. Registros: {"entries":32,"categories":3,"laboratories":6,"equipment":71,"software-inventory":9}. Ocorrências: {"link-incompatible":138,"media-alt-review":88,"https-review":1,"forms-review":6}. Repetição produziu relatório idêntico. Corrige a classificação preliminar de 139 links: 138 incompatíveis nesta triagem e um HTTPS pendente. Não equivale à prova de idempotência em PostgreSQL. Suíte Node, Prettier fixado e CI integral ainda não executados.

Faltam catálogo completo de rotas, módulos locais de equipe, serviços, parceiros, projetos e publicações, fotografias do relatório, transformação semântica, validação integral de slugs e links pelo modelo, resolução explícita de incompatibilidades, migrations reproduzíveis, armazenamento de mídia e importação transacional com prova de rollback e repetição em banco descartável. Nenhum dado real importado. Não ampliar o roadmap.

## Complemento — rotas e fotografias

O fixture histórico contém 82 caminhos, e a busca é coberta separadamente no E2E. Não tratar a antiga contagem de 83 como inventário exaustivo. A reconciliação estática classifica 95 caminhos, dos quais 82 são do fixture e 13 complementares. Grupos: {"editorial":32,"redirect":27,"application":5,"legacy-directory":17,"archive":8,"physical-laboratory":6}. Zero ocorrências de rotas nesta conferência. A classificação deriva das regras atuais de page.tsx, taxonomias e arquivo de notícias; não comprova resposta HTTP nem equivalência visual. Revisar novamente quando os handlers mudarem. Preservar redirecionamentos para Home, Cursos e Parceiros; não recriar registros descontinuados. O arquivo de autores não atribui autoria pessoal.

O relatório fotográfico registra 92 referências, 92 IDs distintos, 8 IDs presentes no manifesto e 84 IDs ausentes. Ausência não significa arquivo perdido: o site seleciona fotografias, não incorpora automaticamente todo o relatório. Não buscar ou fabricar imagens, nem presumir autorização. A conferência não lê binários.

Cinco cenários adicionais executados em JavaScript isolado com as mesmas funções. Executar na raiz:

```powershell
node --test experiments/cms-migration/*.test.mjs
node experiments/cms-migration/reconciliation-cli.mjs
```

A expansão ainda não reconcilia os registros de equipe e parceiros, as substituições editoriais, a apresentação técnica, todos os dados de navegação, a transformação semântica ou as migrations. Não gravar em banco. Node, Prettier e CI integral pendentes; preservar a branch isolada.

## Complemento — fontes institucionais

A projeção de leitura dos módulos reais (sem executar TypeScript no ambiente isolado) confirmou 12 integrantes vigentes, 14 perfis históricos e 25 entradas na lista de ex-integrantes conforme a lógica de filtragem atual. A reconciliação identifica 24 pessoas com slug explícito ({"current":12,"former":12}) e 13 ocorrências sem identidade estável, mantidas pendentes. Perfis históricos vinculados ao mesmo slug não criam uma segunda pessoa nem revogam vínculo vigente. Nomes semelhantes geram revisão, nunca fusão automática.

Foram mapeados 17 parceiros, 44 referências bibliográficas, 4 áreas técnicas, 7 relações laboratório/técnica, 6 cartões de projetos e 14 fontes editoriais. Ocorrências: {}. Os números bibliográficos são referências locais, não identificadores universais. Nenhuma ligação autor/pessoa, slug de parceiro ou projeto é inferida. Os cartões de projetos preservam posições do layout atual, não IDs estáveis de importação. A reconciliação não declara autorização de publicação, disponibilidade de serviços ou vínculo profissional novo.

Sete cenários sintéticos adicionais passaram no ambiente JavaScript isolado. A leitura dos módulos foi projetada por extração restrita de campos para conferência de contagem; a execução real do adaptador TypeScript, do extrator bibliográfico existente e da suíte Node não foi realizada. O CLI separado usa Node 24, importação nativa dos módulos locais e um hook temporário restrito às duas importações sem extensão de team-history.ts. Não altera o código público nem requer dependências novas.

```powershell
node --test experiments/cms-migration/institutional-reconciliation.test.mjs
node experiments/cms-migration/institutional-reconciliation-cli.mjs
```

Ainda faltam revisão das identidades pendentes, mapeamento de conteúdo e campos semânticos, conciliação integral dos módulos e equivalência de renderização, hashes de arquivos reais, migrations reproduzíveis e importação transacional. A aprovação pós-merge da fase 04 permanece bloqueada. Não integrar nem publicar.

## Complemento — transformação semântica candidata

A projeção somente leitura percorre o snapshot editorial completo, não o resultado dos componentes públicos. Cada bloco candidato referencia sua posição original; o ledger classifica os nós textuais do corpo como mapeados, espaços estruturais ou deferidos. Cada bloco registra os caminhos de texto usados. Links incompatíveis não são inseridos nos trechos, mas permanecem no ledger com destino original. A política local/HTTPS reproduz a validação candidata da fase 04, com estado explícito de HTTPS não verificado quando URL não existe. Não executar HTML, reconstruir layout, criar IDs de mídia, resolver destinos pela rede ou alterar datas originais.

Candidatos de imagem incluem referência fora do campo data, nunca um ID inventado; exigem relação real, direitos, validação binária e revisão de alternativa. Atributos de layout, âncoras, metadados e semântica temporal são registrados para revisão. Os formulários permanecem sob controle do código: 18 nós textuais em seis páginas não fazem parte do corpo editorial de 3123 nós. Blocos acima do limite não são truncados. readyForImport permanece false.

Conferência no ambiente JavaScript isolado: {"pages":32,"nodeCount":3123,"formTextCount":18,"coverage":{"structural-whitespace":2085,"mapped":1031,"deferred":7},"mappedExact":1031,"linkCounts":{"incompatible":138,"https-unverified":1,"compatible":170},"blockCounts":{"paragraph":406,"heading":91,"image":16,"list":30},"images":107,"issueCounts":{"attribute-review":724,"link-review":139,"paragraph-review":21,"deferred-text-review":1,"media-resolution-required":107,"media-alt-review":88,"image-block-review":64,"list-review":2,"heading-inline-review":46,"forms-review":6,"figure-layout-review":25,"time-semantics-review":17,"media-format-review":1},"deterministic":true,"unchanged":true}. Comparação por referência dos caracteres de todos os trechos mapeados comprovou igualdade exata, sem duplicação de caminhos. Não confundir essa prova com equivalência do texto público: os componentes filtram suplementos históricos e usam fontes complementares. O ambiente não dispõe de URL nativa; um HTTPS ficou pendente. As referências deferidas apontam ao snapshot original, não a conteúdo descartado.

Nove cenários sintéticos adicionais passaram com as mesmas funções. Executar no Node 24:

```powershell
node --test experiments/cms-migration/semantic-transformation.test.mjs
node experiments/cms-migration/semantic-transformation-cli.mjs
```

A suíte Node, Prettier fixado, comparação com o validador real, equivalência com extratores públicos, resolução de relações e identidades, geração de migrations e importação PostgreSQL continuam pendentes. Sem alteração de runtime, proteção, workflow ou main. Não integrar nem publicar.

## Complemento — contrato de importação e grafo de dependências

O contrato de revisão para cinco coleções usa chave lógica collection/slug, referência de origem, campos candidatos, relações lógicas e bloqueios. Não fornece owner, ID de banco, status de publicação, datas normalizadas ou corpo editorial parcial. As categorias são obtidas da taxonomia local; Cursos sem membros no catálogo permanece referenciado como arquivo, não é descartado. Equipamentos e recursos preservam identificadores, ano, marca, modelo e observações. Fotos, fonte documental, links e conteúdo técnico ainda exigem resolução. Software e as outras cinco coleções permanecem explicitamente pendentes.

A ordenação exige que as dependências precedam os registros, detecta colisões, tipos de relação inválidos, cardinalidade incorreta, alvos ausentes e propaga bloqueios. O classificador de snapshot é uma simulação: candidato a criar, candidato idêntico, conflito ou bloqueado. Não efetua atualização, exclusão ou escrita; registros externos ao plano ficam intocados. O campo managed usado pelo classificador é apenas uma entrada hipotética de prova, não uma garantia de procedência. A futura integração deve obter procedência no servidor e comparar dados efetivos, sob transação e unicidade do banco. Nunca aceitar este relatório como autorização.

Conferência das fontes reais no ambiente JavaScript isolado: {"records":116,"collections":{"categories":3,"entries":32,"services":4,"laboratories":6,"equipment":71},"relations":104,"deferred":15,"graphIssues":[],"blocked":113,"operations":{"create-candidate":3,"blocked":113},"sourceTitles":4}. O CLI registra SHA-256 dos bytes das três fontes locais, que deverão ser conferidos novamente na execução futura. A extração da taxonomia é restrita ao formato atual e exige as quatro chaves esperadas. Não executa código do site.

Oito cenários sintéticos adicionais passaram com as mesmas funções. Executar na raiz:

```powershell
node --test experiments/cms-migration/import-review.test.mjs
node experiments/cms-migration/import-review-cli.mjs
```

### Requisitos de persistência ainda não implementados

- Gerar migration nativa Payload/Drizzle com versões fixadas, revisar SQL, constraints e relações; não usar push em banco existente.
- Aplicar somente em banco descartável de teste, com usuário sem privilégios elevados; testar instalação limpa e restauração.
- Resolver owner existente pelo servidor, manter acesso fechado, usar transação única e IDs reais; não criar nova identidade.
- Impor unicidade da chave por coleção, incluindo namespace comum de páginas/notícias; conferir também comportamento dos rascunhos e versões.
- Revalidar hashes e registros sob transação, recusar divergência, não sobrescrever edições, não excluir ausentes. Repetição idêntica não pode gerar documento ou versão adicional.
- Testar concorrência, conflito, falha após escrita e rollback integral; resolver mídia, direitos e armazenamento antes de importar os documentos que dependem dela.

Nenhuma migration foi gerada ou aplicada. O CLI Node, Prettier e CI integral não foram executados. A homologação pós-merge da fase 04 permanece bloqueada. Não integrar, expor painel ou publicar.

## Complemento — infraestrutura de prova transacional

A preparação cria uma pasta nova .local/cms-import-proof, usa o lockfile fixado da foundation e copia apenas o modelo fechado e sua identidade nativa. Não substitui migrations históricas. A configuração usa push false, pasta de migrations própria, transações serializáveis, role e banco dedicados em loopback, comentário de identificação do banco e verificação de privilégios. Não inicia servidor HTTP nem cria banco automaticamente. O comentário é uma proteção operacional adicional, não comprovação de ausência de dados reais. Exigir instância descartável e banco novo, nunca reutilizar banco institucional. Sem alterações de CI.

A prova usa somente duas fixtures fixas, um usuário sintético nativo, Local API e transactionID compartilhado; overrideAccess true restrito a essa prova experimental, sem endpoints e sem uso em produção. Rascunhos são criados em uma transação; falha injetada depois da primeira criação deve desfazer documentos e versões. Repetição exige correspondência dos campos sintéticos verificados e não cria novas versões. Divergência aborta, sem update ou delete. Isso não constitui verificação completa de procedência editorial, nem importador real. A fixture de usuário é criada fora do lote; rollback do lote não apaga esse usuário.

Seis cenários passaram com um adaptador simulado em JavaScript isolado: criação, repetição, rollback, conflito, transação indisponível e falhas de identidade/rollback. Não há PostgreSQL nem Node 24 disponíveis no ambiente desta revisão; os scripts de configuração e prova real não foram executados. A versão de Node disponível é 22.16.0. A API de transações foi conferida na documentação do Payload (https://payloadcms.com/docs/database/transactions). Validar a versão fixada na execução real.

A geração e aplicação de migrations nativas ainda exigem instalação pelo lockfile, banco descartável preparado separadamente e revisão do SQL produzido. O diretório de destino é ignorado pelo Git; nenhum SQL gerado foi versionado. Não usar comandos destrutivos de migration. A configuração é candidata e deve ser validada em Node 24.22.3 ou posterior da linha 24 com npm 11. A prova real também precisa ser ampliada para concorrência, divergência e recuperação após falha no commit; o teste simulado não demonstra isolamento PostgreSQL.

Verificações sem banco:

```powershell
node --test experiments/cms-migration/synthetic-import.test.mjs
node experiments/cms-migration/prepare-import-proof.mjs
```

O segundo comando apenas prepara arquivos; requer Node 24. Não executar migration nem prova real até revisar a configuração e confirmar isolamento. Prettier, suíte Node integral, instalação, geração de migrations, PostgreSQL, CI e homologação pós-merge permanecem pendentes. Nenhum dado institucional importado, sem publicação.

## Complemento — concorrência e confirmação de commit

O importador sintético agora separa falhas antes do commit das falhas de confirmação. Após commit resolvido, consulta os dois registros sem transactionID e exige exatamente os IDs criados ou encontrados, vínculo, estado draft e campos da fixture. Se a confirmação falhar, retorna erro; não desfaz uma transação já finalizada nem tenta automaticamente novo lote. Se commit lançar erro, tenta limpeza e informa resultado incerto mesmo quando a limpeza resolve. Isso não substitui uma estratégia de reconciliação durável para dados reais.

Motivação adicional: relato upstream https://github.com/payloadcms/payload/issues/19920 sobre commit rejeitado sem propagação. Não foi confirmada a aplicabilidade à versão 3.94.2 fixada neste projeto. A verificação independente é defesa adicional, não correção do framework.

A suíte simulada anterior foi ampliada de seis para onze cenários (não somar novamente os seis substituídos). Todos os onze passaram no ambiente JavaScript isolado com as mesmas funções: inclui 50 transações simuladas concorrentes, commit revertido silenciosamente, exceção antes/depois de persistir e troca de ID na releitura. O adaptador simula snapshots e conflitos por epoch; não é PostgreSQL, não prova SQLSTATE, constraint, isolamento real ou atomicidade de versões.

O roteiro real agora contém quatro chamadas concorrentes sobre banco recém-migrado e exige exatamente duas criações confirmadas, contagens de documentos e versões estáveis na repetição e classificação de rejeições por SQLSTATE conhecido. Erro desconhecido é falha da prova, inclusive erro de confirmação sem SQLSTATE. Inclui edição deliberada apenas da fixture sintética, seguida de rejeição de sobrescrita. A prova real não foi executada: não há migration gerada, Node 24 ou PostgreSQL disponíveis para esta execução. Sem mudança de dependências, CI, main ou publicação. Continua proibida a importação institucional e a integração antes da homologação.

## Revisão local complementar

Disponível em [procedimento de revisão local](cms-import-local-review.md). O roteiro registra seis suítes, quatro CLIs sem banco e Prettier em evidência local vinculada ao SHA, com falha explícita e sem autorização de importação. Não substitui os gates. O ambiente desta intervenção dispõe apenas de Node 22.16.0 e npm 10.9.2, sem PostgreSQL ou Prettier instalado; roteiro integral não executado. A geração da migration continua condicionada a Node 24, instalação estrita, banco descartável e revisão do SQL. Não foram criados novos cenários simulados nem alterados workflows.

## Evidência local de persistência

A execução complementar em Node 24 e a primeira prova sintética em PostgreSQL 18.7 foram concluídas pelo mantenedor no commit 3d0ddc0. Ver [evidência e fontes efetivas](cms-migration-evidence.md), que atualiza as limitações de execução registradas acima sem apagar o histórico. A migration gerada e revisada será adotada com hashes conferidos, preservação do SQL e formatação fixada. Ainda não há autorização de importação institucional ou homologação do CI.
