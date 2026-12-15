# Upload privado pelo painel — Fase 07

> Política revisada no PR #142 por decisão do mantenedor: uploads válidos ficam imediatamente disponíveis para utilização editorial. Não há aprovação individual de direitos, referência documental obrigatória ou segundo aprovador. O controle opcional de disponibilidade é administrativo, não um fluxo de autorização jurídica. Os arquivos continuam privados; somente referências tecnicamente válidas podem integrar uma publicação. Ver [política vigente](cms-media-availability-policy.md).

## Base homologada

PR #138 consolidado em 16d0f5b7a84b3f3dc098f70dda2f0ec1f5330dcf. [CI #1003 pré-merge](https://github.com/renanmoraiss/NTC/actions/runs/49428266791) e [CI #1004 pós-merge](https://github.com/renanmoraiss/NTC/actions/runs/49429238035): seis jobs e sete artefatos por execução. Pós-merge: SHA-256 e CRC dos sete ZIPs conferidos, quatro relatórios Playwright vinculados ao SHA e run com 214 testes aprovados, sem falhas, instabilidades ou omissões, 16 PNGs estruturalmente válidos; 32 verificações PostgreSQL, dez migrations, 27 cenários e bloqueios, 13 testes HTTP. Logs confirmam ingestão, normalização, concorrência, isolamento, rollback, auditoria e descarte dos binários.

## Contrato de transporte

POST /api/ntc/admin/media/upload existe exclusivamente na integração descartável Next. Reutiliza a fronteira de origem, host, método e overrides. Aceita application/octet-stream com Content-Length positivo de até 5 MiB, sem transfer/content encoding, título e alternativa em cabeçalhos codificados e validados. Não recebe nome, caminho, proprietário, estado ou direitos do cliente. Admissão global e MFA verificadas antes da leitura pela aplicação; leitura limitada pelo tamanho declarado e prazo de dez segundos, dois envios simultâneos por processo. Não mantém transação durante a leitura. Revalida MFA na gravação sob a autoridade existente antes de chamar a ingestão transacional. Limite JSON original de 4096 bytes inalterado. Respostas privadas sem cache, cookie novo ou URL de arquivo.

## Capacidade e interface

A capacidade experimental limita 20 imagens e 50 MiB por proprietário, 200 imagens e 256 MiB no conjunto dos binários privados. Contabiliza bytes normalizados reais sob o lock transacional global existente, inclusive restritos; repetição idêntica não consome cota. Limites iniciais da fixture, não dimensionamento definitivo.

O painel permite enviar arquivo, título e alternativa, desabilita envio até hidratação, limpa seleção e recibo em recusa, novo envio e ocultação, informa explicitamente draft/restricted. Cancelamento no cliente não garante reversão de operação já confirmada. Nenhuma visualização pública, download, promoção de direitos ou aprovação automática. A promoção editorial exige evidência documental verificável e operação separada; envio não implica titularidade.

## Provas e pendências

HTTP real com imagem superior a 4096 bytes, ausência de sessão, senha sem MFA, origem falsa, cabeçalho inválido, mídia inválida, excesso de tamanho, tipo/encoding recusados, GET recusado, persistência privada, repetição e saturação de quantidade por proprietário na fixture. Chromium real com seleção de arquivo, recibo restrito e limpeza após recusa. Guard estático verifica caminho separado e ordenação da admissão, MFA, leitura e revalidação. Shell exige quatro eventos de ingestão aceitos e ausência de binários residuais.

Os limites globais e de bytes ainda precisam de provas específicas de saturação; concorrência por processo não substitui limites no proxy de produção nem homologação de antimalware e backup. Sharp permanece no lockfile existente; dependência direta e infraestrutura devem ser revisadas antes de produção. Nenhuma migration histórica, dependência, workflow, timeout de CI, limite JSON ou conteúdo público alterado. Prettier fixado e provas integradas novas indisponíveis localmente. PR em draft até CI integral.
