# Aplicação institucional autônoma do NTC

## Fonte da aplicação

O novo site usa Next.js, React e TypeScript. O catálogo editorial em `web/src/data/site-content.json` contém 14 páginas e 18 matérias. As imagens são servidas de `web/public/images/`, a navegação é implementada no próprio projeto e nenhum comando de execução depende do CMS ou da infraestrutura do site anterior.

O registro de 83 caminhos e as somas de integridade SHA-256/Git SHA de todas as mídias ficam em `web/tests/fixtures/`, sem endereços do servidor anterior. Contatos utilizam rascunhos `mailto:`, sem envio nem armazenamento no servidor. Links para currículos e instituições são destinos opcionais, acionados pelo usuário, não requisições para renderizar o site.

## Invariantes de execução

- Nunca buscar conteúdo, HTML, CSS, JavaScript, imagem, font, formulário ou JSON de um site antigo.
- Nenhum `fetch`, serviço externo, iframe, tag de script ou mídia remota é necessário para abrir uma página.
- Não reintroduzir ferramentas de coleta de páginas de outros sites.
- `npm run check:independence` verifica origem local, ausência de dependências do CMS e arquivos de imagem.
- `npm run check:content` verifica estrutura, conteúdos e imagens locais.
- Testes Playwright abortam requisições de outra origem e cobrem os 83 caminhos registrados no próprio projeto.

## Publicação e direitos

O PR é de desenvolvimento. Nem o DNS, a hospedagem nem o site já publicado são alterados aqui. Antes do lançamento oficial devem ser revisados DNS, proxy, cache/CDN, HTTPS, headers, indexação, redirecionamentos, conteúdo, formulários e plano de reversão. O `noindex` de homologação só deve ser retirado na publicação aprovada.

**Hospedar uma imagem ou texto no repositório novo não transfere direitos autorais.** O NTC deve comprovar autorização/licença de textos, fotos, marcas e logomarcas usados. Não remover evidências de titularidade de terceiros nem afirmar posse legal sem documento.

Registros históricos anteriores continuam recuperáveis no histórico Git; não são consumidos no checkout atual, nem pelo build, nem pelos testes. Não reescrever a história Git sem decisão separada e consciente.
