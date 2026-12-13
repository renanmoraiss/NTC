# Fase 05 — evidência de persistência e fontes efetivas

## Evidência local

Referência: commit 3d0ddc033d6aa4ff0f21866f4482ed11b2f0271b. O mantenedor enviou a saída local de Node 24.23.0 e npm 11.21.3: 46 testes aprovados, quatro CLIs aprovados, Prettier integral aprovado, checkout limpo. Instalação estrita da PoC: 286 pacotes instalados, 287 auditados, zero vulnerabilidades conhecidas e zero scripts de instalação não revisados. PostgreSQL 18.7 no Windows; banco novo ntc_cms_import_poc, role dedicada, schema public inicialmente vazio. Migration 20261213_021805_content_import registrada no batch 1, Ran Yes.

Resultado da prova enviado pelo mantenedor: quatro tentativas simultâneas, uma concluída e três rejeitadas; Synthetic transaction, rollback, contention and conflict proof passed. O roteiro também verifica rollback de documentos e versões após falha injetada, estabilidade na repetição, vínculo e rascunhos, rejeição de divergência e preservação da edição sintética. Não equivale a teste de carga, restauração, migração de banco existente, importação institucional ou CI completo. Preservar banco e evidência; a prova exige banco inicialmente sem fixtures, não repetir nela.

O ZIP fornecido foi reaberto: snapshot com 64 tabelas, 573 colunas, 46 enums, 298 índices e 111 chaves estrangeiras. Os hashes SHA-256 dos três arquivos originais estão fixados em adopt-reviewed-migration.mjs. A adoção usa Prettier 3.10.1, verifica igualdade exata dos dois corpos SQL e igualdade semântica do snapshot JSON, registra hashes originais e formatados e não altera migrations da foundation, banco ou runtime. O índice é normalizado pelo formatador fixado e conferido quanto ao nome/import esperado. Não foi executada a adoção neste ambiente. A cópia versionada será gerada pelo mantenedor que possui os bytes originais e as dependências. Ainda não é usada automaticamente pelo preparador experimental.

## Fontes efetivas da apresentação

O snapshot bruto é evidência de origem, não fonte única de todos os textos efetivamente publicados. Revisão de InstitutionalPage e extractPostArticle no commit de referência determina a separação abaixo; não alterar conteúdo nem renderer nesta etapa.

- 18 notícias: reutilizar extractPostArticle em web/src/lib/post-article.ts. A imagem de abertura e corpo vêm do extrator; não importar navegação, autoria, comentários ou metadados duplicados do HTML histórico. O registro de 2019 sem corpo mantém a nota de arquivo do componente, sem fabricar texto. A categoria de apresentação, data, link de retorno e alternativa de imagem precisam manter a semântica atual.
- quem-somos: AboutPage e fontes da equipe atual/histórica; não usar corpo histórico bruto como substituto.
- parceiros: PartnerDirectory e records.ts.
- equipamentos: EquipmentInventory e report-infrastructure.json.
- analise-termica, ensaios-mecanicos, ensaios-nao-destrutivos e processamento-e-fabricacao: LaboratoryContent e laboratory-pages.ts.
- caracterizacao-de-materiais e projeto-de-p-e-d: componentes específicos MaterialCharacterizationContent e ResearchDevelopmentContent.
- ultimas-noticias e eventos: introduções do renderer e YearlyArchiveListing, com taxonomia e filtragem existentes.
- cursos: texto institucional atualmente definido no renderer, não anúncios históricos removidos.
- projetos: projectContent, seis cartões e linhas de apoio, além da introdução do renderer.
- publicacoes: getPublicationRecords, introdução do renderer e agrupamento anual; não reconstruir autores por coincidência de nomes.

A lista cobre as 14 páginas e 18 notícias do catálogo; não representa ainda extração ou teste de equivalência. Preservar também TechnicalVisual, formulários, títulos, navegação, arquivos, rotas complementares e redirecionamentos, sob controle do código até integração pública validada. Mídia, direitos, identidade estável de software/projetos/parceiros, pessoas pendentes e relações continuam bloqueios. Importação real permanece negada.

## Estado de homologação

EA.7 continua vigente; CI pós-merge da fase 04 bloqueado por faturamento. Esta evidência é complementar e não altera critérios de merge, proteção, workflows ou deploy. Não integrar. Sem custo adicional contratado.

## Projeção das notícias efetivas

A revisão experimental effective-posts.mjs importa diretamente extractPostArticle e postExcerpt do site, sem duplicar o extrator. Capa e corpo são projetados separadamente. Cada sourceRoots[N] aponta para o nó original correspondente a nodes/N no relatório semântico; o sufixo restante do caminho é preservado. Folhas fora da seleção são registradas como excluídas pela apresentação atual, sem remoção do snapshot. Estrutura desconhecida permanece não resolvida, sem fallback. Datas originais, taxonomia, nota de arquivo, resumo e alt de apresentação são mantidos como evidência, não aprovação de mídia ou normalização de datas. Formulários históricos ficam separados. A revisão não escreve no Payload.

Conferência no ambiente JavaScript isolado sobre o catálogo do commit 7680021: 18 notícias reconhecidas, 18 capas, 1 registro exclusivamente fotográfico, 21 blocos candidatos de corpo, 90 folhas de texto no corpo, 0 folhas fora da seleção, 0 imagens no corpo e 0 links no corpo. Determinismo, fontes intactas e referência dos nós de abertura/corpo conferidos. Para essa conferência, foram removidas somente as anotações TypeScript e a sintaxe de módulos do extrator, sem runtime Node; URL indisponível nesse ambiente, portanto links HTTPS não validados aqui. Os cinco testes Node adicionados e o Prettier fixado ainda exigem execução local. O roteiro complementar inclui a nova suíte e CLI, mantendo as seis suítes e quatro CLIs anteriores. Nenhuma autorização de importação ou alteração do CI.

## Projeção das páginas institucionais efetivas

A validação local do commit 7ca4c0a foi enviada pelo mantenedor: 51 testes, cinco CLIs, Prettier integral e checkout limpo. A nova revisão effective-pages lê os módulos de laboratório, caracterização, P&D, visuais, equipe, parceiros e publicações diretamente. Os textos literais de JSX são candidatos conferidos por presença nos componentes atuais, sem usar as propostas editoriais como substituto. A projeção separa blocos, referências a diretórios e arquivos dinâmicos, mídia e formulários. Não modifica o renderer. Para quatro técnicas, preserva métodos, grupos e detalhes e seleciona somente a primeira foto como o componente atual; fotos não exibidas ficam referenciadas. Para caracterização e P&D, mantém as listas dos módulos. Cursos, eventos e notícias preservam a introdução atual. Quem Somos, equipamentos, parceiros, projetos e publicações ainda exigem projeção ou integração especializada; não duplicar entidades em parágrafos. Não pressupor equivalência integral de apresentação. As referências posicionais não são IDs de persistência. Ainda faltam resolução de mídia, revisão dos vínculos e conferência de layout, títulos e literais de mídia. Nenhuma autorização de importação.

Conferência JavaScript isolada com os módulos de dados e catálogo atuais: 14 páginas, 172 blocos candidatos e 20 referências de mídia exibida (não arquivos únicos). Cinco novos testes Node e uma CLI são incluídos no roteiro local; a execução nativa e Prettier permanecem pendentes. CI obrigatório bloqueado, sem alteração de main, dependências ou workflows.

Revisão subsequente: as duas figuras literais foram conferidas no JSX (caminho, alt e legenda); a legenda da fonte técnica de Quem Somos não é exibida pelo componente e fica nula na projeção. O kicker de P&D foi incluído, elevando a contagem prevista a 173 blocos. Esta revisão não constitui teste de renderização ou validação binária de mídia.
