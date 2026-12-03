# Monograma MC — 3 opções (T19c)

Folha comparativa: `comparativo.png` (16/32 reais e ampliados 4x, 180, 512 reduzido, maskable em círculo; fundo escuro e claro).
Regerar: `node docs/marca/monograma/gerar-monograma.mjs`. Nada em `src/` nem os ícones atuais foram alterados.

| Opção | Ideia | Arquivos (prefixo) |
|---|---|---|
| A | M e C encaixados: o C sai de trás da perna direita do M | `opcao-a-*` |
| B | M dentro do C; o M fecha a abertura do C (contraforma) | `opcao-b-*` |
| C | MC lado a lado, moldura arredondada fina | `opcao-c-*` |

Por opção: `-icon.svg` (64x64, traço normal), `-small.svg` (traço grosso p/ 16-32px), `-maskable.svg`, `-16.png`, `-32.png`, `-180.png` (sem cantos), `-512.png`, `-maskable-512.png`.
Tudo em traços (sem fonte), tile `#000`, glifo marfim `#F4F1EA`, mesma geometria monoline do wordmark (bojos circulares, M de vértice central).
Maskable: glifo medido no PNG 512, raio máx ≤ 204,8 px (40%): A 200,8 · B 189,9 · C 200,8. A e C precisaram de escala 0,79 e 0,73; B cabe a 0,95.

## Legibilidade
- 16px: C lê "MC" nas letras; A lê "MC" com o C mais fino; B vira anel com mancha no meio (forma distinta, letra M só aparece a partir de 32px).
- 32px: as três leem bem.
- 180/512: as três limpas.

## Recomendação: **B**
1. Continua a família visual do símbolo atual (anel); o "C" é o anel aberto, então monograma e marca não brigam.
2. É a única que cabe sozinha no círculo maskable com folga (189,9 de 204,8), mantendo tamanho grande; A e C encolhem.
3. Forma única no favicon (anel aberto) em vez de duas letras coladas; C é genérica (qualquer "MC" em tile).
Ressalva: em 16px o M some; se o dono priorizar ler as letras na aba, escolher C.
