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
