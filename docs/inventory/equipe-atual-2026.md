# Equipe atual e registros anteriores — 17/11/2026

## Origem dos dados e autorização

A planilha `Dados Equipe NTC.xlsx`, enviada pelo responsável pela atualização institucional, contém **nove integrantes da equipe atual**. A divulgação dos dados foi explicitamente autorizada. A fonte registra nome completo, e-mail de contato e URLs de Currículo Lattes e, quando disponíveis, LinkedIn.

Os dados públicos da equipe atual estão em `web/src/lib/current-team.ts`, separados dos 14 perfis do arquivo anterior mantidos em `web/src/lib/records.ts`. A planilha original não foi adicionada ao Git, para evitar uma segunda cópia desnecessária dos dados de contato.

## Tratamento aplicado

- **9 integrantes atuais:** todos possuem e-mail e Currículo Lattes; **6 possuem LinkedIn**.
- URLs sem esquema foram prefixadas com `https://`; os links `http://lattes.cnpq.br` foram normalizados para `https://lattes.cnpq.br`.
- Parâmetros de rastreamento `utm_*` foram removidos de uma URL do LinkedIn, preservando o endereço do perfil.
- Links de perfis abrem em nova aba com `noopener noreferrer`; e-mails utilizam `mailto:`.
- Quando uma pessoa não possui LinkedIn na planilha, nenhum ícone/link fictício é exibido.
- A planilha não informa cargos, categorias, biografias atuais ou fotos. Nenhuma dessas informações foi inventada.
- A lista nominal institucional registra **26 pessoas**, incluindo Diego Morais Junqueira, que também consta na equipe atual. A união dos nomes publicados com as **14 biografias próprias** resulta em **26 membros anteriores distintos** e preserva as **14 URLs individuais**, inclusive a de Diego, sem duplicá-lo na lista anterior.
- Os links históricos continuam acessíveis por suas rotas originais. As páginas antigas documentam informações referentes à data de publicação, sem apresentá-las como biografias atuais.

## Escopo e critérios de aceite

A nova divisão aparece em `/quem-somos/`, em seções distintas **Equipe atual** e **Membros anteriores**. As páginas e categorias históricas continuam disponíveis.

Validar o registro de 9 atuais e 26 anteriores; as URLs de todos os currículos; ausência de links vazios; visibilidade e operação por teclado; comportamento a 320 e 390 px; e regressões do acervo. Os testes automáticos não comprovam que perfis externos ainda respondem a requisições, nem substituem revisão institucional da versão apresentada.

## Manutenção futura

Quando houver alterações de equipe, atualizar a lista vigente somente com informação autorizada e datada. **A ausência de um integrante na nova planilha não autoriza a exclusão de sua página histórica**; registros de acervo permanecem sujeitos à política de preservação.

## Apresentação institucional — coordenação e grupos de integrantes

A página Quem Somos apresenta uma seção própria para a **Coordenação do NTC**, além das duas únicas seções de pessoas (**Equipe Atual** e **Membros Anteriores**). Foram utilizados o retrato institucional `/images/content/07cfc1954448325f99d7.jpg` e as seis informações de formação e experiência registradas no conteúdo institucional preservado: formação na UNIFEI e no ITA, atuação na Embraer de 2001 a 2011 e atividades acadêmicas na UNIFEI. O contato eletrônico e os links de perfis do coordenador vêm da planilha da equipe vigente.

A seção **Membros Anteriores** preserva os agrupamentos da relação nominal institucional: Graduação (9), Mestrado (3), Doutorado (10) e Pós-doutorado (3). Um perfil individual não classificado naquela relação aparece em Outros integrantes (1), sem categoria presumida. As informações biográficas individuais disponíveis são exibidas como resumos nos cartões, preservando seus links e a contagem de **26 pessoas distintas**.

As âncoras internas da página e da Home utilizam navegação nativa com `scroll-behavior: smooth` no documento. A preferência `prefers-reduced-motion: reduce` mantém o deslocamento imediato sem animações.

## Fotografias oficiais e perfis individuais — 18/11/2026

Foram fornecidas e autorizadas nove fotografias pessoais nomeadas para divulgação no site.
As imagens foram convertidas para WebP (máximo 460 px em cada dimensão), mantendo a
proporção original e sem alterações de identidade, e registradas em
`web/public/images/team/current/`. Cada integrante tem uma referência explícita
no cadastro `current-team.ts`, com a mesma foto no card e na respectiva página
`/equipe/<slug>/`. A substituição de `Felipe_Silva.png` (arquivo inválido para
publicação) utilizou exclusivamente `Felipe_S.png`, reenviado pelo responsável.

| Integrante                       | Fotografia autorizada  |
| -------------------------------- | ---------------------- |
| Antonio Carlos Ancelotti Junior  | `Carlos_Ancelotti.png` |
| Thiago de Freitas Silvano        | `Thiago_DeFreitas.png` |
| Diego Morais Junqueira           | `Diego_Morais.png`     |
| Gustavo Henrique Maia dos Santos | `Gustavo_Henrique.png` |
| Kleber Roberto da Silva Santos   | `Kleber_Santos.png`    |
| Eduardo Ribeiro Ancelotti        | `Eduardo_Ribeiro.png`  |
| Felipe Eduardo Ribeiro Silva     | `Felipe_S.png`         |
| Renan de Souza Stockler Morais   | `Renan_Morais.png`     |
| José Claudio Isaias              | `Jose_Claudio.png`     |

A foto institucional da coordenação em `/quem-somos/` usa o mesmo retrato novo de
Antonio Carlos Ancelotti Junior. Sua foto antiga não é mais apresentada na seção.
A página histórica de Diego também exibe sua foto atual, preservando o conteúdo e a URL.
Os ex-integrantes sem fotografia autorizada continuam com avatar neutro de inicial.

**Ordem vigente da equipe atual:** Antonio, Thiago e, na sequência anterior,
Diego, Gustavo, Kleber, Eduardo, Felipe, Renan e José Claudio.

Não foram inventados cargos, qualificações ou biografias para os demais integrantes.
As nove páginas institucionais permitem consultar seus contatos e perfis profissionais
e acadêmicos autorizados; informações históricas continuam disponíveis separadamente.

## Ajuste de enquadramento dos retratos — 18/11/2026

As nove imagens originais continuam intactas. Cada integrante possui uma configuração
de foco (`x`, `y`) e aproximação (`zoom`) no cadastro
`web/src/lib/current-team.ts`, aplicada pelo componente `TeamPortrait` nos
cards e perfis. O retrato maior de Antonio na coordenação utiliza o mesmo foco,
com aproximação mais discreta.

O recorte é feito apenas na apresentação (`overflow: hidden`,
`object-fit: cover` e transformação CSS). Não há substituição de rostos,
esticamento de fotografias nem geração de imagens artificiais.

Os retratos de Gustavo e Eduardo, originalmente de corpo inteiro, recebem maior
aproximação para que o rosto fique visível nos cards. Os arquivos de Diego e
Renan possuem resolução menor; aproximá-los não aumenta seu detalhamento.
Há testes que impedem espaços vazios nas bordas do retrato e verificam as
imagens no navegador. A conferência visual humana continua recomendada.
