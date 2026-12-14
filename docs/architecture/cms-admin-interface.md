# Fase 06 — interface administrativa

Base: main `29d5583514ce34f906f5761068deeea08c96357c`, Quality #930, seis jobs e sete artefatos. Seguir ADR 001 e roadmap ativo. A migração local de 367 rascunhos está registrada em cms-migration-evidence.md; não importar, restaurar nem publicar dados nesta entrega.

## Primeira entrega: idioma e identificação

O painel experimental existente usa as traduções nativas do Payload em português (`pt`) e o sufixo institucional NTC / UNIFEI no título. A dependência de traduções já resolvida no lockfile passa a ser declarada explicitamente na mesma versão 3.94.2, sem atualizar resoluções. Não alterar autenticação, permissões, schema, migrations, guards, endpoints ou site público. A suíte HTTP autenticada verifica o idioma do documento e o título na página de login, além das verificações de segurança anteriores.

## Limites e homologação

Esta entrega não integra o modelo de conteúdo institucional ao painel, não habilita acesso com MFA real e não autoriza acesso público. O painel de prova da fase 02B continua isolado e usa fixtures descartáveis. O design institucional completo, a integração com os controles nativos de identidade e MFA, os testes de acessibilidade e a revisão visual em navegador continuam no escopo da fase 06, sem ampliar o roadmap. A adoção de marcas e imagens deve respeitar os ativos autorizados do projeto.

A execução de Prettier, instalação estrita, testes HTTP reais e os seis jobs/sete artefatos pré e pós-merge ainda precisa ser confirmada para esta entrega. Manter PR em draft enquanto não houver validação. Não realizar deploy nem alterar proteções.

## Personalização visual isolada

O mantenedor confirmou visualmente o login nativo, a recuperação de senha, o título e a tradução no painel experimental da revisão 84796f9, com Node 24.23.0, npm 11.21.3, instalação estrita aprovada e 32 testes locais aprovados. Essa evidência não se transfere automaticamente à revisão seguinte. O CI #931 terminou com seis falhas, sem artefatos e sem logs disponíveis; a causa não foi confirmada.

Os componentes nativos graphics.Logo, graphics.Icon e beforeDashboard recebem a marca do NTC, identificação de navegação e apresentação institucional. O preparador copia exclusivamente o PNG local já usado no site público; não busca arquivos externos. O CSS é limitado aos componentes novos e aproveita a paleta existente, preservando os temas, fontes e controles de formulário nativos. O painel explicita seu caráter experimental. Os testes HTTP verificam a marca na tela de login, a resposta PNG e a presença da introdução após autenticação, sem substituir os testes de segurança.

Ainda é necessária a execução real do CI, a revisão visual em ambos os temas e em largura móvel, a navegação por teclado e a integração segura do modelo e MFA. Nenhuma autorização de publicação, alteração de schema, importação institucional, dependência nova ou mudança de workflow nesta personalização.

## Refinamento visual

A captura local apresentada pelo mantenedor confirmou a introdução institucional no tema escuro e revelou que o texto do ícone de navegação excedia o espaço nativo. A revisão substitui o ícone por um monograma compacto de 20 px, troca a faixa azul extensa por cabeçalho neutro de duas colunas e concentra o aviso experimental em um bloco discreto. Em telas estreitas as colunas passam a uma única coluna. O logotipo existente permanece no login; não é criada uma marca oficial nova. A paleta do Payload continua controlando os temas e os elementos interativos nativos. Não há métricas fictícias nem links para coleções não integradas. A revisão visual em claro/escuro e dispositivos estreitos, o teclado, o Prettier e o CI permanecem pendentes para esta revisão.

## Ajuste da identificação e do cabeçalho

A pedido do mantenedor, o ícone passa a apresentar a sigla NTC completa em SVG escalável dentro da área nativa, sem ampliar artificialmente o contêiner da navegação. O cabeçalho contém somente identificação institucional, título e descrição. O aviso sobre ambiente experimental foi retirado da interface, mas os limites operacionais continuam vigentes e documentados aqui. A prova HTTP passa a exigir a sigla completa e a ausência do aviso, preservando todos os testes de autenticação, autorização e isolamento. A legibilidade do ícone nos tamanhos reais, a revisão nos dois temas e a homologação do CI continuam pendentes. Nenhuma abertura do painel, alteração de MFA, migrations, dados ou deploy é autorizada por esta mudança.

## Organização das coleções administrativas

O mantenedor aprovou a última apresentação local. O módulo collection-presentation.mjs prepara quatro grupos nativos do Payload e colunas de listagem específicas para as dez coleções de conteúdo e users. Trata-se somente de metadados de apresentação para a futura integração do painel, sem registrar ou abrir coleções no painel 02B atual. O modelo histórico, os campos, slugs, regras de acesso, versões, endpoints e migrations permanecem intactos. A matriz de apresentação não concede permissões, não consulta o banco nem adiciona links para conteúdo fechado.

A suíte existente test:cms-admin passa a incluir testes que carregam a fábrica real de conteúdo e identidade em diretório temporário, verificando grupos, existência dos campos, imutabilidade do modelo e manutenção das negativas de acesso. O CI #937 da revisão 82d1078 registrou seis falhas, sem artefatos ou etapas disponíveis e com BlobNotFound nos logs consultados. Manter o PR em draft até homologação válida; não atribuir causa sem evidência. A abertura das coleções depende da integração segura de identidade e MFA; a configuração visual isolada não constitui integração.

## Homologação visual em navegador real

O CI #942 (revisão 6df6b58) aprovou Quality, Windows, PostgreSQL e CMS Foundation. O CMS Admin HTTP falhou na identificação institucional no HTML do login; o gate corretamente recusou o merge. Os 13 testes HTTP originais passaram. A ausência do marcador na resposta não demonstra, isoladamente, a causa da falha de apresentação no navegador.

A revisão acrescenta verificação dos quatro componentes no import map gerado, mantém idioma, título, PNG, autenticação, cookie HttpOnly, sessão, isolamento da coleção e logout sob prova HTTP e verifica a apresentação no DOM real do Chromium. O navegador deve mostrar formulário de senha, identificação institucional, logotipo local carregado, cabeçalho autenticado e sigla NTC completa, sem aviso experimental. Qualquer falha visual reprova a mesma suíte após a tentativa de logout; o diagnóstico contém somente a etapa e contagem de erros JS, sem imprimir HTML ou credenciais. A navegação e os WebSockets ficam restritos à origem local. Não há nova dependência de manifesto: o job administrativo instala o workspace pelo lockfile existente e o Chromium pelo Playwright já fixado em 1.65.1. Permanecem os seis jobs, sete artefatos, timeouts e permissões do workflow. Para reproduzir a prova Docker local autorizada, instalar também as dependências da raiz e executar npx playwright install --with-deps chromium antes da rotina já documentada. A aprovação integral e a causa final da falha anterior ainda dependem do novo CI; nenhum deploy ou merge foi realizado.
