# Site institucional autônomo — NTC

A aplicação de produção é Next.js/React, com dados editoriais próprios no repositório e mídias servidas localmente em `web/public/images`. Nenhuma página depende de consulta, execução, plugin, API ou servidor do CMS anterior.

**Publicação:** a independência de código não comprova a migração da hospedagem. Antes de publicar, aprovar direitos de uso de textos, imagens e marcas, revisar DNS, redirecionamentos, cache, headers, indexação e resultados de testes em navegador. Não alterar `main` nem fazer deploy sem autorização.

**Conteúdo:** `web/src/data/site-content.json` é a fonte editorial única. Links acadêmicos externos são referências clicáveis e não carregamento de recursos. Formulários geram rascunhos `mailto:`; sem backend de envio.

**Segurança de regressão:** `npm run check:decoupling` e testes E2E verificam dados, arquivos, recursos remotos e HTML. Utilitários de captura externa foram retirados do checkout ativo. Documentos antigos, quando preservados como histórico, não são código de produção nem autorizam novas capturas.

**Direitos:** cópia local não equivale a cessão de direitos. O aceite institucional das fotos e textos deve ser registrado antes da publicação oficial.
