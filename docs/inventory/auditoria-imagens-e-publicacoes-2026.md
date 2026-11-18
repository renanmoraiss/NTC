# Auditoria de imagens e publicações — 18/11/2026

## Escopo

Revisão do catálogo e das imagens públicas da aplicação NTC-Website no PR #22.
O inventário original permanece versionado para rastreabilidade; a interface
mostra apenas informações com conteúdo real. Nenhuma alteração foi publicada em produção.

## Publicações sem conteúdo

Identificadas **6 entradas de Cursos**, todas datadas de 19/03/2017, com
título `Em breve!`, sem informação útil sobre eventos, cursos ou inscrições:

- `/1267/`
- `/em-breve/`
- `/em-breve-2/`
- `/em-breve-3/`
- `/em-breve-4/`
- `/em-breve-5/`

O catálogo público passa de **24 para 18 registros históricos com conteúdo**.
Busca, arquivos de categorias e listagens usam o mesmo filtro. As seis URLs
antigas redirecionam para `/cursos/`. A captura bruta mantém os 24 registros,
sem exposição direta dessas seis páginas, para auditoria documental.
A página de Cursos deixa de exibir os cards vazios. Artigos históricos deixam
de carregar o carrossel de posts relacionados com miniaturas de 110×80 px.

## Imagens — correções nesta etapa

| Superfície | Correção | Critério |
| --- | --- | --- |
| Análise Térmica | Substituída capa de produto pequena por fotografia autêntica de amostras de compósitos do acervo | Texto alternativo descreve a amostra; não atribui o equipamento incorreto ao laboratório |
| Projetos | Substituído destaque de equipe de motociclismo por registro real de usinagem | Conteúdo mais adequado à página de P&D |
| Publicações | Substituída capa raster com logotipo por fotografia real de material compósito | Não usa arte genérica como fotografia científica |
| Eventos | Foto de destaque substituída por registro histórico mais legível de premiação em congresso | Evento e pessoas não são apresentados como atuais |
| Como Solicitar Serviços | Capa de 523×393 px substituída por fotografia institucional de ensaio em alta resolução | Evita ampliação excessiva |
| Galeria | Imagens passam a usar `object-fit: contain` e enquadramento central | Pessoas e equipamentos não são cortados |
| Parceiros | Logos não são ampliados além da área reservada; centralização e proporção preservadas | Integridade das marcas |
| Arquivo/notícias | Imagens das capas recebem foco vertical moderado; repetição das miniaturas antigas removida | Melhor consistência entre cards |
| Conteúdo histórico | Imagens declaradas com até 160 px não são usadas como imagem editorial ampliada | Evita apresentar miniaturas pixeladas |

## Imagens que exigem nova fonte autorizada

As fotografias e imagens históricas de **equipamentos específicos** incluem
alguns recortes pequenos e fotografias de catálogo, por exemplo:
`375fc64b24cc8937104f.jpg`,
`f9a4fddb4af166f508b6.jpg`,
`9fa2eb631d5619d30b1e.jpg` e
`d407f19568f5e2667d5c.jpg`.

Para substituí-las corretamente por fotos em alta resolução, é necessário
um arquivo autorizado do **mesmo equipamento** (ou uma imagem ilustrativa
explicitamente identificada e devidamente licenciada).
Não devem ser substituídas por fotos de equipamentos diferentes nem
apresentadas como registros reais do laboratório. As imagens antigas não
foram apagadas do acervo.

O prédio em `quem-somos` também usa fotografia histórica de 800×550 px;
uma versão original maior deverá ser priorizada quando disponível.
As fotografias autorizadas dos integrantes da Equipe Atual, seus nomes e
enquadramentos não foram alterados nesta etapa.

## Critérios para aprovação

- Conferir páginas `/cursos/`, `/acervo-historico/`,
  `/eventos/`, `/publicacoes/` e `/equipamentos/`.
- Inspecionar capas técnicas na Home e nas páginas institucionais em
  larguras de 320, 390, 768 e 1440 px, e a galeria com fotografias de pessoas.
- Garantir que todas as imagens tenham conteúdo, legenda e enquadramento coerentes.
- Executar `npm.cmd run check`, `npm.cmd run build` e
  `npm.cmd run test:e2e` e revisar o CI Linux/Windows.
- Manter o PR em Draft até aceite visual; sem merge ou deploy automático.
