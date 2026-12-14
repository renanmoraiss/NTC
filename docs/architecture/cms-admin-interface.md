# Fase 06 — interface administrativa

Base: main `29d5583514ce34f906f5761068deeea08c96357c`, Quality #930, seis jobs e sete artefatos. Seguir ADR 001 e roadmap ativo. A migração local de 367 rascunhos está registrada em cms-migration-evidence.md; não importar, restaurar nem publicar dados nesta entrega.

## Primeira entrega: idioma e identificação

O painel experimental existente usa as traduções nativas do Payload em português (`pt`) e o sufixo institucional NTC / UNIFEI no título. A dependência de traduções já resolvida no lockfile passa a ser declarada explicitamente na mesma versão 3.94.2, sem atualizar resoluções. Não alterar autenticação, permissões, schema, migrations, guards, endpoints ou site público. A suíte HTTP autenticada verifica o idioma do documento e o título na página de login, além das verificações de segurança anteriores.

## Limites e homologação

Esta entrega não integra o modelo de conteúdo institucional ao painel, não habilita acesso com MFA real e não autoriza acesso público. O painel de prova da fase 02B continua isolado e usa fixtures descartáveis. O design institucional completo, a integração com os controles nativos de identidade e MFA, os testes de acessibilidade e a revisão visual em navegador continuam no escopo da fase 06, sem ampliar o roadmap. A adoção de marcas e imagens deve respeitar os ativos autorizados do projeto.

A execução de Prettier, instalação estrita, testes HTTP reais e os seis jobs/sete artefatos pré e pós-merge ainda precisa ser confirmada para esta entrega. Manter PR em draft enquanto não houver validação. Não realizar deploy nem alterar proteções.
