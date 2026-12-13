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
