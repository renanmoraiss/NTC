# Pendências verificáveis — revisão de 16/11/2026

A migração local está descrita em [MIGRACAO-LOCAL-2026.md](MIGRACAO-LOCAL-2026.md). A lista abaixo distingue implementação de comprovação e não considera conteúdo migrado apenas por existir rota.

| ID  | Estado                                                                                                 | Critério para conclusão                                                                    |
| --- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| P01 | Referência visual V3.1 não fornecida nesta sessão                                                      | Comparar com a versão aprovada da equipe                                                   |
| P02 | 83 endereços com rotas locais; 14 páginas e 24 posts preservados                                       | Executar E2E e revisar visualmente as 83 páginas                                           |
| P03 | 14 perfis históricos preservados; sete biografias incompletas. Um perfil também consta da equipe atual | Obter dados autorizados para complementar apenas os registros históricos ainda incompletos |
| P04 | 17 imagens de organizações locais; quatro slugs opacos sem atribuição confiável                        | Confirmar qual nome corresponde a cada identificador                                       |
| P05 | Galeria de fotos operante, acervo de mídia pode ser parcial                                            | Confirmar inventário de galeria e licenças/autorizações                                    |
| P06 | Formulário prepara e-mail local sem backend                                                            | Implementar e homologar envio somente após definição de privacidade e antispam             |
| P07 | Comentários WordPress antigos não reativados                                                           | Definir se devem existir na nova versão e em qual sistema                                  |
| P08 | Serviço de WhatsApp/Instagram ainda não confirmado                                                     | Validar canais antes de colocar URLs de contato                                            |
| P09 | Nove integrantes atuais cadastrados a partir da planilha autorizada; demais dados vigentes pendentes   | Homologar visualmente a equipe e revisar equipamentos, serviços, parcerias e políticas     |
| P10 | `noindex`, bloqueio em `robots.txt` e CSP habilitados                                                  | Ajustar indexação apenas ao publicar e com autorização                                     |
| P11 | Build, lint, Playwright, auditoria de acesso e imagens não executados nesta sessão de migração         | Executar no Windows com Node 24 e npm 11                                                   |
| P12 | ESLint 9 recebeu aviso de depreciação anterior                                                         | Atualizar dependências separadamente, com testes completos                                 |
| P13 | Domínio, hospedagem e plano de rollback não tratados nesta feature                                     | Aprovar implantação como atividade posterior                                               |
