# TS04 — auditoria de consistência dos gates (etapa 1)

Base: `572470f36b9cb048e30f4fc3c8fa07840a4b66ef`, árvore `c333c05333dde3f8e6a93257a3a264166611be00`, não truncada. Esta revisão é parcial; não homologa exceções JavaScript nem substitui o CI.

## Regressão confirmada

O gate estático de upload privado ainda procurava `admitted = await deps.admit` após a introdução de admissão booleana explícita. Na base, o índice era -1; o teste de ordenação falharia independentemente do comportamento do núcleo. A correção conserva a ordenação admissão → autorização → leitura → persistência e exige as expressões estritas. Também verifica a instalação/remoção do listener de cancelamento, a recusa antes da escrita e o registro da regressão no gate obrigatório. As condições modificadas foram avaliadas nos blobs reais; a suíte estática completa não foi executada.

## Evidência local reproduzida

Node 22.16.0, TypeScript 5.8.3, Linux. Reexecução das sete suítes/grupos disponíveis: configuração administrativa (4), sessão administrativa (9), emissão MFA (4), transações de sessão (7), provisionamento TOTP (3), perfil TOTP (8), upload e autoridade (13). Total: 48/48 testes, sem falhas. Typecheck estrito dos módulos locais, incluindo dependências copiadas, com noUncheckedIndexedAccess, erasableSyntaxOnly e verbatimModuleSyntax: aprovado. Os 20 arquivos locais correspondem aos seguintes blobs da base:

| Arquivo | Blob |
| --- | --- |
| `experiments/cms-native-next/native-admin-config-core.mts` | `fcf9bc7a7f6ac35b739d410505d426b3a77a1872` |
| `experiments/cms-native-next/native-admin-config-core.test.mjs` | `1d16580b9ad2c46ea5419efc0454c0ec03b9f0c5` |
| `experiments/cms-native-next/native-admin-identity.mts` | `93a19939a941b059161ffd66cd57e09c158ba199` |
| `experiments/cms-native-next/native-admin-session-core.mts` | `898a6dc23d8042e0f81daae35d164a6df67f1d0d` |
| `experiments/cms-native-next/native-admin-session-core.test.mjs` | `007cde58424f1538c691655cb98bd4c17bccec89` |
| `experiments/cms-identity/native-mfa-token.mts` | `01682309daeaf97a6f8ac502ec42db955f00cfc6` |
| `experiments/cms-identity/native-mfa-token.test.mjs` | `684e075a9aa96584deb464d1b7b1a1bc57ade9de` |
| `experiments/cms-identity/native-session-transaction-core.mts` | `db9e0b9584f077ebe9cd31a222a9ee0f3cefad85` |
| `experiments/cms-identity/native-session-transaction-core.test.mjs` | `154c911f84a32803e6aa7ec6a903bcd76a616306` |
| `experiments/cms-identity/native-totp-envelope.mts` | `20297e64d2d707f9d0574320ce5750acefd20178` |
| `experiments/cms-identity/native-totp-provisioning.mts` | `532fc375006d4e61dd1c7cf5c27c0010993daec5` |
| `experiments/cms-identity/native-totp-provisioning.test.mjs` | `814fb7d3d648aed6618ebfe6d0f7c9dce4409e46` |
| `experiments/cms-identity/native-totp-profile-reference.test.mjs` | `a66c922366dfdfa05c4584bdb004a7d5c7d247be` |
| `experiments/cms-identity/native-totp-profile.mts` | `3144c28de591881a8cf493b84d87906d9d91d290` |
| `experiments/cms-identity/native-totp-profile.test.mjs` | `b9e9e7dd14b71d972eaa94c3dd100a23bede9a55` |
| `experiments/cms-native-next/native-media-upload-authority.mts` | `73eabaa9f3827f1d7ecba27ab8156feff8089a3c` |
| `experiments/cms-native-next/native-media-upload-authority.test.mjs` | `91bdca96f78aed3a21a053f308c67e1532b68b63` |
| `experiments/cms-native-next/native-media-upload-cancellation.test.mjs` | `4ba744f46b2602468c7ca54093f57734ab71efb1` |
| `experiments/cms-native-next/native-media-upload-core.mts` | `130a9c6ebe8d39f14a7b2946ae6e13bfcbea0adc` |
| `experiments/cms-native-next/native-media-upload-core.test.mjs` | `fdcab3b1601b9a48ea29543b69fd1c819f04d14b` |

## Inventário e alcance

- 523 caminhos JS/TS (252 TypeScript, 271 JavaScript), contagem por extensão na árvore; não é cobertura tipada.
- 117 referências explícitas a arquivos .test.mjs em scripts test:* do package.json (116 caminhos distintos), todas existentes.
- 99 entradas explícitas no tsconfig.contracts.json, todas existentes; existência não comprova resolução transitiva ou compilação integral.
- Preparadores históricos de batch, media e provenance continuam pinados. Não foram alterados.
- A CI usa pull_request e push para main; a ausência de execução em um commit de feature não constitui aprovação.

## Bloqueantes

Clone indisponível no ambiente local por falha de DNS. Dependências fixadas de Payload, Next, otplib, PostgreSQL, toolchain Node 24/TS 5.9 e formatação integral não foram executadas nesta etapa. Falta auditar a topologia completa das fixtures, a resolução transitiva do typecheck e os testes de migração com catálogo real, bem como os gates Linux/Windows, os artefatos e R01–R06. Nenhum gate removido, nenhuma exceção homologada, nenhuma alteração de banco, DNS ou deploy.
