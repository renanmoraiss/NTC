# Revisão das provas de concorrência e autoridade

Base: commit `1f4f1a064c9f634b348122f66ac45e2a4b6b863e`. Os executores `experiments/cms-identity/concurrency.mjs` e `experiments/cms-authority/authority-integration.mjs` são provas operacionais PostgreSQL, chamadas por `scripts/ci/postgres-infrastructure.sh`, não endpoints nem serviços do CMS publicado. A autoridade, o provedor de chaves e os serviços criptográficos que exercitam já residem em módulos TypeScript. Os cenários, SQL de teste, barreiras concorrentes, encerramento dos processos e evidências permanecem obrigatórios.

A lógica duplicada de interpolação restrita da fixture e leitura de resultados do psql passa a usar `fixture-query.mts`. O núcleo valida o namespace sintético (incluindo o sufixo de restauração), os valores permitidos, o formato de bytea e as confirmações de COMMIT/ROLLBACK. Não constitui um driver de consultas de produção. Os dois executores mantêm as diferenças existentes de gerenciamento de processos e release.

Classificação candidata: manter os executores JavaScript como provas operacionais até a homologação integral, sem aprovação global de exceções. O teste unitário cobre o contrato compartilhado; não substitui os 27 cenários de concorrência e os testes de autoridade em PostgreSQL real. A prova integrada, a formatação e a verificação com a toolchain fixada continuam pendentes.
