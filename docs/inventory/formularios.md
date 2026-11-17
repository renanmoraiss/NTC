# Contratos públicos dos formulários

Inspeção somente leitura em 12/11/2026. Evidência estruturada: [forms.json](forms.json). Foram observados sete formulários de contato/orçamento e formulários de comentários em artigos. Nenhum envio foi executado.

## Contato

Fonte: https://www.ntc.eng.br/contato/. Contact Form 7, formulário 849 na página 86, método POST; action pública `/contato/#wpcf7-f849-p86-o1`. Presença de integração reCAPTCHA no HTML.

| Rótulo                   | Nome HTML      | Tipo     | Obrigatório observado |
| ------------------------ | -------------- | -------- | --------------------- |
| Seu nome (obrigatório)   | `seu-nome`     | text     | Sim                   |
| Seu e-mail (obrigatório) | `your-email`   | email    | Sim                   |
| Assunto                  | `your-subject` | text     | Não                   |
| Sua mensagem             | `your-message` | textarea | Não                   |

Campos auxiliares `_wpcf7`, `_wpcf7_version`, `_wpcf7_locale`, `_wpcf7_unit_tag`, `_wpcf7_container_post`, `_wpcf7_posted_data_hash`, `_wpcf7_recaptcha_response` existem. Seus valores de execução não são preservados no repositório.

## Laboratórios, caracterização e P&D

Páginas: `/analise-termica/`, `/processamento-e-fabricacao/`, `/ensaios-mecanicos/`, `/ensaios-nao-destrutivos/`, `/caracterizacao-de-materiais/`, `/projeto-de-p-e-d/`.

São formulários do tema, classe `dt-contact-form dt-form`, método POST. Não há `action` explícita na tag. O handler JavaScript/servidor, destinatário, proteção contra abuso e confirmação de entrega ainda exigem investigação em ambiente autorizado.

| Rótulo   | Nome HTML   | Tipo atual         | Regra observada                                                                              |
| -------- | ----------- | ------------------ | -------------------------------------------------------------------------------------------- |
| Nome     | `name`      | text               | Obrigatório                                                                                  |
| E-mail   | `email`     | text               | Obrigatório; classe de validação de e-mail                                                   |
| Telefone | `telephone` | text               | Obrigatório com validação de telefone apenas em Ensaios Mecânicos; opcional nos outros cinco |
| Mensagem | `message`   | textarea, 4 linhas | Obrigatória                                                                                  |

Campos auxiliares: `widget_id`, `send_message`, `security_token`. Apenas nomes são documentados; tokens nunca devem ser copiados do HTML para o novo site.

Ensaios Mecânicos e Ensaios Não Destrutivos instruem o solicitante a informar tipo de ensaio, tipo/número de amostras e condições particulares. Essa instrução faz parte do contrato técnico mesmo estando em texto, e deve acompanhar os campos. Os formulários não são intercambiáveis com o de Contato.

## Comentários

Exemplo: https://www.ntc.eng.br/novas-instalacaoes-ntc/. Contém comentário publicado, campo de comentário, nome/e-mail obrigatórios, website e escolha de salvar nome/e-mail/website no navegador. Outros artigos apresentam regras distintas de abertura dos comentários. Inventariar por artigo; manter datas/autoria/URLs, sem transportar e-mails privados de moderação ao frontend.

## Critério de implementação futura

Não expor um botão que simule sucesso. A implementação local pode encaminhar claramente à página oficial enquanto a integração está pendente. Antes de habilitar envio: validar esquema completo; testar obrigatoriedade, formatos, falha de rede, rejeição do servidor, rate limiting, acessibilidade e confirmação de recebimento em homologação autorizada. Definir com a equipe destinatário, retenção, reenvio e observabilidade sem registrar conteúdo pessoal.

Não há evidência, nesta inspeção, de anexos nesses sete formulários. Isso não exclui outros fluxos ainda não auditados nem autoriza retirar um campo encontrado posteriormente.

## Implementação de rascunhos locais — PR #14 (17/11/2026)

A interface reconstruída mantém os **sete pontos de entrada** documentados, com composição local de mensagens pelo protocolo mailto:. Isso **não é envio de formulário pelo servidor**: o visitante precisa confirmar a mensagem no aplicativo de e-mail, e o site não tem como garantir abertura do cliente nem entrega ao destinatário.

- **Contato:** nome e e-mail obrigatórios; telefone, assunto e mensagem opcionais, conforme a estrutura observada do Contact Form 7. Na ausência de assunto, usa o título padrão de contato. O assunto preenchido pelo visitante é preservado no rascunho.
- **Seis páginas técnicas:** nome, e-mail e mensagem obrigatórios; telefone obrigatório **somente** em Ensaios Mecânicos. O assunto e o corpo identificam automaticamente a página de serviço, sem atribuir um destinatário diferente do e-mail institucional já divulgado.
- **Ensaios Mecânicos e Ensaios Não Destrutivos:** repetem a orientação histórica sobre tipo de ensaio, tipo/número de amostras e condições particulares. Para ajudar a estruturar a solicitação, esses dados podem ser preenchidos em campos **adicionais opcionais**. Não foram promovidos artificialmente a obrigatórios.
- **Validação:** o navegador valida obrigatoriedade e formato de e-mail; telefone informado deve conter 10–13 dígitos, incluindo DDD e, quando aplicável, código do país. Campos de texto possuem limites de tamanho, inclusive a mensagem.
- **Rascunho:** destinatário ntc@ntc.eng.br, assunto e corpo codificados para URL. O corpo inclui todos os campos informados, contexto do serviço e mensagem. Não há upload nem anexo, e nenhuma mensagem é enviada automaticamente.
- **Alternativas:** após preparar a mensagem, o visitante vê uma prévia legível, um link para tentar abrir novamente seu aplicativo de e-mail e um botão para copiar o texto completo. Se a API de área de transferência estiver indisponível, pode selecionar e copiar manualmente.
- **Privacidade:** dados digitados são usados apenas no estado da página no navegador e na URL mailto: passada ao cliente de e-mail. A aplicação não grava mensagens nem recebe dados via API; o cliente de e-mail do visitante processa o conteúdo segundo suas próprias condições.

**Limitações:** o sistema operacional pode não ter cliente padrão configurado; alguns aplicativos de e-mail podem limitar o tamanho do corpo passado em uma URL mailto:. Em ambos os casos, a cópia manual é a alternativa. Nunca apresentar uma tela de sucesso de envio com base apenas na preparação de um rascunho.

A paridade exata de destinatários, mensagens de confirmação, antispam e tratamento de anexos da aplicação WordPress permanece pendente de autorização e configuração institucional para uma futura integração, caso o NTC decida habilitar envio real.
