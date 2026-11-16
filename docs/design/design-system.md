# Design System inicial

Direção V3.1 informada no briefing: institucional e industrial, sem efeitos decorativos. Implementação nova; comparação com os arquivos V3.1 ainda pendente.

- Cores: navy #0B1C2C, blue #12354A, cyan #17B8C4, paper #E8EEF2 e branco. Ciano claro em fundo escuro; teal #08717B para links em fundo claro. Contraste automatizado no Playwright/axe; revisão humana ainda necessária.
- Tipografia local de sistema (Arial/Helvetica/sans-serif) para build independente de rede. Inter/Manrope continuam opções para validação e distribuição local com licença. Títulos com escala fluida de 2 a 4,5rem; texto 1rem, entrelinha 1,65; sem texto técnico pequeno.
- Espaçamento: múltiplos de 8px; container 1200px; margens 32px desktop e 20px mobile. Bordas 1px e sem arredondamento nos painéis. Sombra somente no controle flutuante de WhatsApp, quando habilitado.
- Layout: grade de duas colunas desktop, uma coluna mobile. Breakpoints de composição 480/600/800/1100px; navegação própria em 1180px. Testar também tamanhos intermediários.
- Botões e links de ação com alvo mínimo 44px, estados hover/foco; outline 3px, sem depender de cor apenas. Setas indicam navegação e links oficiais; sem bibliotecas visuais conflitantes.
- Cabeçalho usa marca PNG original 126×60. Rodapé usa variante branca oficial sem filtros de cor. Imagens preservadas em disco, derivadas responsivas por next/image. Origem e SHA256 no inventário.
- Menu disclosure: estado único; teclado Tab/Shift+Tab, Enter/Espaço, Escape; clique fora; mobile inline sem armadilha de foco. Não é um menu de aplicação ARIA.
- Componentes: cabeçalho, rodapé, links, seções institucionais, aviso local, contato, estado de erro e 404. WhatsApp aparece como controle circular fixo de 56px no canto inferior direito. Instagram e WhatsApp sem destino confirmado abrem um aviso, com Escape e clique externo. LinkedIn confirmado aparece no cabeçalho e no rodapé. Ícones de telefone e e-mail acompanham os contatos; nomes acessíveis identificam os controles sem texto visível.
- Formulários locais não implementados nesta primeira entrega: contato encaminha para os sete fluxos oficiais inventariados. Nenhuma confirmação fictícia.
- Sem animações de entrada, carrossel automático, rastreamento, embed externo ou fontes remotas. Preferência de movimento reduzido respeitada.

A Home é uma composição inicial com parágrafos transcritos e acessos locais. Páginas internas renderizam o conteúdo público capturado, com abas e acordeões expostos para leitura e imagens locais. O texto é preservado pela captura, mas a equivalência integral de funcionalidades, galeria, arquivos e acervo ainda depende da matriz e de revisão institucional.
