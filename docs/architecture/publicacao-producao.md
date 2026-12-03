# Publicação controlada

A configuração padrão continua sendo homologação, com noindex, robots.txt bloqueado e sitemap vazio. Noindex não é autenticação; use a proteção de acesso da hospedagem para prévias privadas.

Somente após aprovação institucional, configurar as variáveis no ambiente de produção da hospedagem:

```dotenv
NTC_ENABLE_INDEXING=1
NTC_PUBLIC_ORIGIN=https://ntc.eng.br
```

Recompilar e implantar. A política exige ambiente de produção, origem oficial exata e host oficial; rejeita previews da Vercel. O proxy reverso deve preservar e validar o host, sem confiar em cabeçalhos encaminhados pelo cliente. Configurar o alias www para redirecionar ao domínio principal. O sitemap reúne páginas atuais, notícias, laboratórios e equipe; busca e aliases legados não são listados. Conferir a estratégia de indexação dos arquivos de categoria, data e autor no inventário de migração. O site mantém a CSP e o cache-control existentes.

## Checklist

- [ ] Resolver os alertas de dependências e confirmar todos os checks.
- [ ] Confirmar autorização institucional, direitos de conteúdo, titularidade e recuperação de contas.
- [ ] Validar formulários (atualmente apenas rascunhos mailto) e política de privacidade.
- [ ] Fazer backup e testar a recuperação do WordPress, mídia, banco e DNS.
- [ ] Homologar em endereço separado com HTTPS e proteção de acesso.
- [ ] Conferir URLs antigas, redirecionamentos, 404, canônicas, sitemap, acessibilidade e desempenho.
- [ ] Aprovar hospedagem e custos, configurar alertas e responsáveis.
- [ ] Configurar domínio e HTTPS no provedor. Alterar apenas registros web, preservando MX, SPF, DKIM e DMARC.
- [ ] Após aprovação do corte, habilitar indexação e conferir respostas reais do domínio oficial e dos previews.
- [ ] Em incidente, desabilitar indexação, reimplantar e reverter os registros web para a infraestrutura anterior preservada, conforme o plano.

O PR não altera DNS, configurações remotas, WordPress ou publicação oficial.
