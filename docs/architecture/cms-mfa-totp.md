# CMS — fundamentos HOTP/TOTP (03C.1)

Estado: primitivas experimentais, não conectadas ao runtime. Não concedem acesso nem criam credenciais persistidas.

## Perfil inicial

- HMAC-SHA-1, seis dígitos decimais e período de 30 segundos, epoch Unix zero. Escolha de interoperabilidade com aplicativos autenticadores; SHA-1 aqui é HMAC, não hash de senha nem assinatura digital.
- Segredo de 20 bytes (160 bits) gerado por randomBytes do Node. Base32 maiúsculo de 32 caracteres sem padding, aceito somente em formato canônico. Base32 é codificação, não criptografia.
- Contador inteiro de 64 bits big-endian na primitiva HOTP; relógio Unix em milissegundos inteiros seguros, obtido pelo servidor. Nenhuma escolha de tempo, algoritmo, dígitos ou janela pelo cliente.
- Janela de verificação fixa: anterior, atual e próximo (tolerância de um período em cada direção). Não ampliar automaticamente, nem sincronizar com horário declarado pelo cliente.
- Comparar códigos ASCII de tamanho fixo com timingSafeEqual e examinar todos os períodos elegíveis. Rejeitar coincidências ambíguas. Não afirmar que o fluxo completo é de tempo constante.
- A primitiva matchTotpTimeStep devolve bigint ou null. O contador zero é válido; usar comparação explícita com null, não truthiness. Erros de parâmetros internos devem falhar fechados na fronteira de serviço.

Os algoritmos SHA-256/SHA-512 e oito dígitos são suportados na primitiva HOTP para verificação dos vetores RFC, mas não negociados no perfil do CMS. Não há biblioteca externa nem código de criptografia implementado manualmente; HMAC e aleatoriedade usam node:crypto. A codificação Base32 e a truncagem seguem as especificações.

## Verificação e limites

47 testes: dez vetores HOTP, 18 vetores TOTP com três algoritmos, 19 testes de geração, codificação, limites, formatos, janela e colisão. Os valores de exemplo são públicos e não representam segredos reais. Os testes incluem datas além de 2038, contador superior a 32 bits e coincidência de dois períodos.

O código TOTP ainda pode ser aceito novamente pela primitiva; o teste explicita esse comportamento. Na fase de consumo, comparar o contador aceito com o último persistido e avançá-lo atomicamente na mesma transação que consome o desafio, revalida a conta/versão e autoriza a etapa seguinte. Não atualizar contador em memória como controle de replay. Se uma janela futura for aceita, a monotonicidade pode rejeitar o período atual até o relógio alcançá-la; não reduzir o contador para resolver isso.

Não armazenar o segredo em texto claro, logs, auditoria ou URLs de rede. O próximo desenho deve usar criptografia autenticada com chave separada e versão de chave, vínculo ao identificador da credencial/conta, controle de rotação, desafios de enrollment, recuperação e rate limiting. A janela aumenta a probabilidade de acerto por tentativa; limitar tentativas persistentemente antes de expor qualquer verificador. TOTP não é resistente a phishing em tempo real. Não criar sessões administrativas apenas com o resultado desta função.

## Reprodução

Executar node --test experiments/cms-identity/totp.test.mjs e npm run test:cms-identity. A suíte também integra npm run check. Não requer PostgreSQL, servidor ou dependências novas. Antes do merge, executar as quatro verificações gerais no Windows e conferir CI.

Referências: [RFC 4226](https://www.rfc-editor.org/rfc/rfc4226), apêndice D; [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238), apêndices A e B (chaves dos tamanhos apropriados a cada algoritmo); [RFC 4648](https://www.rfc-editor.org/rfc/rfc4648), seção 6.
