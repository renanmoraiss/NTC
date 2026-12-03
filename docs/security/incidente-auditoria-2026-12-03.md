# Incidente de auditoria — 03/12/2026

A execução [Quality 47163609183](https://github.com/renanmoraiss/NTC-Website/actions/runs/47163609183), após o merge do PR #56, passou em instalação, check e build em Linux e Windows. A auditoria de produção passou, mas a auditoria completa bloqueou os novos alertas de cross-spawn e minimatch. E2E não foi executado.

- cross-spawn 7.0.6: atualizar para 7.1.0, conforme [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m).
- minimatch 11.0.1 e 11.0.9: testar 11.0.10 nas cadeias de lint que usam a linha 11, preservando a linha 3.1.5. Consultar [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) e os demais avisos atuais.
- O aviso anterior de picomatch [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) foi retirado. Reavaliar e remover a exceção em PR revisado após confirmar auditoria limpa; não ampliar nem prorrogar seu escopo.

## Correção candidata

Em checkout limpo desta branch, com Node 24 e npm 11:

```powershell
npm.cmd pkg set "overrides.cross-spawn@^7=7.1.0" "overrides.minimatch@^11=11.0.10" "overrides.@typescript-eslint/typescript-estree.minimatch=11.0.10"
npm.cmd install --package-lock-only --ignore-scripts
npm.cmd ci
npm.cmd ls cross-spawn minimatch --all
npm.cmd run audit:policy
npm.cmd run check
npm.cmd run build
npm.cmd run test:e2e
```

Interromper se qualquer comando falhar. Revisar o diff do manifesto e lockfile, especialmente novos nós, integridade, versões e flags dev. Não usar force, legacy-peer-deps, desabilitar auditoria ou editar hashes à mão. Caso o registry ainda reporte novos avisos, registrar seus identificadores e tratar separadamente. Nenhuma atualização está comprovada até o lockfile ser gerado pelo npm e os checks passarem.

A falha independente do Dependabot (run 47163676606) foi de inicialização do contêiner do atualizador. Não confundir com o bloqueio de segurança do Quality.

## Resultado da correção

O PR #57 foi integrado em 03/12/2026 no commit f304ca4. O comando de atualização explícita `npm update cross-spawn minimatch --package-lock-only --ignore-scripts --prefer-online` materializou os overrides no lockfile. A auditoria local registrou zero vulnerabilidades conhecidas; 197 testes locais passaram. A execução [Quality 47185955065](https://github.com/renanmoraiss/NTC-Website/actions/runs/47185955065) passou em Linux e Windows, incluindo instalação, build, auditoria e E2E. A retirada da exceção é uma alteração separada, sem mudanças de versões.
