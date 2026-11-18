# Modelo de ameaças — site institucional autônomo

O site é uma aplicação Next.js, com conteúdo e mídias armazenados no próprio repositório. Não há integração ativa com outro CMS nem backend de envio de formulários.

Controles principais:

- Versões de dependências fixadas e auditadas; sem segredos no código-fonte.
- Conteúdo estruturado renderizado via React; nunca executar HTML arbitrário externo.
- Política CSP com scripts, imagens, fontes e conexões restritos à própria origem.
- Não permitir importações, proxies ou capturas automáticas de servidores de terceiros.
- Formulário só prepara um rascunho no dispositivo do visitante; não declarar envio ou recebimento pelo servidor.
- Links externos são acionados pelo usuário, não usados na composição das páginas.
- Testes de rota e navegador devem reprovar recursos externos e referências ao CMS anterior.
- Integração na branch principal e publicação somente após revisão, testes e aprovação.

Riscos remanescentes: terceiros podem deter direitos sobre fotos, textos e marcas; links externos acadêmicos podem mudar; servidor/DNS/HTTPS/cache da hospedagem final ainda não foram auditados; indexação permanece desativada no ambiente atual; um serviço de formulário futuro exigirá tratamento de dados, antispam, validação e política de privacidade.
