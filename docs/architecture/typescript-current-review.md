# TS04 — inventário intermediário e bloqueantes de integração

## Base verificável

Fotografia da árvore completa, não truncada, do commit `a9f4138c9269f8594db47718e5b14424d30a7522` (88 commits à frente da main na conferência anterior). O [inventário inicial](typescript-inventory.json) permanece histórico; [typescript-inventory-current.json](typescript-inventory-current.json) registra esta nova base. São contagens de caminhos, não LOC, cobertura de tipos ou alcance em produção.

| Domínio | TypeScript | JavaScript |
| --- | ---: | ---: |
| `experiments/cms-admin` | 9 | 12 |
| `experiments/cms-authority` | 2 | 5 |
| `experiments/cms-content` | 1 | 4 |
| `experiments/cms-foundation` | 3 | 4 |
| `experiments/cms-identity` | 33 | 54 |
| `experiments/cms-migration` | 32 | 100 |
| `experiments/cms-native-next` | 56 | 52 |
| `scripts` | 0 | 23 |
| `web` | 101 | 1 |
| **Total** | **237** | **255** |

Dos 255 arquivos JavaScript, 132 têm nome de teste/spec e 123 não. A configuração estrita `tsconfig.contracts.json` declara 84 entradas explícitas; isso não mede a cobertura transitiva nem a conformidade com o Payload instalado. A classificação abaixo é candidata, não lista de exceções homologada.

| Classificação | Caminhos |
| --- | ---: |
| `adapter-candidate` | 23 |
| `configuration-review` | 9 |
| `generated-map-review` | 1 |
| `logic-priority-review` | 15 |
| `operational-proof-review` | 71 |
| `other-review` | 4 |
| `test-review` | 132 |
| `typescript` | 237 |

## Bloqueante detectado e correção

O preparador ativo `scripts/prepare-cms-foundation.mjs` materializava oito módulos históricos em `native-next/cms-migration`, mas as novas fachadas dependem de oito módulos TypeScript adicionais. A revisão dos imports estáticos encontrou a cadeia completa de 16 módulos locais de migração e um contrato de rotas em `cms-content`. A lista explícita de cópia foi ampliada, sem mudar a topologia de imports nem as permissões. Uma regressão automatizada verifica o fechamento dos imports relativos estáticos nesse conjunto. O teste não cobre imports dinâmicos, resolução de pacotes ou boot do Payload.

Preparadores históricos que exigem checkout pinado permanecem intactos; não se deve remover seus controles de revisão para executá-los na branch atual.

## Prioridades restantes

1. Tipar lógica ativa de identidade/sessão e a fronteira HTTP (`native-http-boundary`, `native-session-transactions`, `native-bootstrap`, `native-totp`).
2. Revisar o modelo de conteúdo e a configuração administrativa com os tipos oficiais do Payload; distinguir adaptadores de lógica ativa.
3. Classificar o alcance de `concurrency`, `authority-integration`, provas sintéticas, `draft-compatibility` e `owner-assignment-review`; decidir conversão ou retenção justificada com evidência.
4. Auditar preparadores, imports, testes obrigatórios, formatação e compatibilidade da toolchain fixada.
5. Executar gates completos Linux/Windows, PostgreSQL/Payload, build e E2E; revisar R01–R06, exceções por caminho e evidências antes de declarar TS04 concluído.

Não há aprovação global de exceções, homologação de CI, alteração de schema, deploy ou DNS nesta etapa. A validação de execução da fixture materializada permanece obrigatória. A estimativa anterior baseada em commits deve ser reavaliada pelo alcance real, não usada como percentual de cobertura.
