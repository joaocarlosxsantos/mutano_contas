# Guia de marca — Mutano Contas (T19a)

Base: `docs/identidade-visual.md` (livro-caixa noturno, fundo `#000`, acento único marfim `#F4F1EA`, Hanken Grotesk + IBM Plex Mono).
Assets regeneráveis com `node docs/marca/gerar-marca.mjs` (só usa `sharp`, já no projeto).

## 1. Nome

**Nome definido pelo dono (T19a): "Mutano Contas"** (substitui "Razão" e "Financeiro 2.0"). Nome curto para espaços estreitos, ícone de app e PWA: **"Mutano"**.

Uso: "Mutano Contas" com M e C maiúsculos, resto minúsculo (nome próprio). Nunca "MUTANO CONTAS", nunca "Mutano-Contas".

## 2. Símbolo e wordmark

**Símbolo oficial (T21a, escolha do dono): monograma B, "M dentro do C".** O M fica no centro de um C grosso e fecha a abertura dele; leem-se as iniciais de Mutano Contas numa forma só, geométrica e monoline, sem gradiente nem enfeite. Substitui o antigo anel com dupla régua (que fica só no histórico git). Os assets `docs/marca/monograma/opcao-a|c-*` são as opções descartadas (referência).

Geometria (caixa 64x64, centro 32,32): C = arco raio 22, traço 6, aberto 38° para cada lado à direita; M = traço 4,8, hastes x 22,5 e 42,5, base y 42, vértice (32,5; 34). Bbox do glifo: x 7..51,7, y 7..57 (viewBox `7 7 45 50`). **Versão pequena** (aba 16-32px, `icon.svg`/`favicon.ico`): C raio 20 traço 8, M traço 6. Em 16px o M se funde e o símbolo lê como "C com miolo"; a partir de 32px o M aparece.

**Wordmark "Mutano Contas":** traço único de espessura constante (monoline 3,6), desenhado em vetor (não depende de fonte instalada), geométrico: bojos circulares (r 9), M de hastes retas com vértice central, "C" aberto em arco, "t" com pé curvo. Caixa 312×34. Há também o **wordmark curto "Mutano"** (154×34), mesma geometria.

**Lockups:**
- **Horizontal** (`logo-horizontal*`): símbolo + "Mutano Contas".
- **Compacto** (`logo-compacto*`): símbolo + "Mutano". Usar em sidebar, topo mobile e onde faltar largura.

A folga entre símbolo e wordmark é grande (≈ 2/3 da largura do símbolo) para os dois nunca se fundirem. O centro vertical do símbolo alinha com o centro das maiúsculas; a altura do símbolo (50) é a do wordmark em caixa (34 x 1,5 = 51).

## 3. Arquivos

| Arquivo | Uso |
|---|---|
| `logo-mark.svg` | símbolo marfim, para fundo preto/escuro |
| `logo-mark-claro.svg` | símbolo tinta `#14130F`, para fundo claro |
| `logo-mark-mono-preto.svg` / `-mono-branco.svg` | 1 cor: impressão, carimbo, PDF, sobre foto |
| `wordmark*.svg` | "Mutano Contas" sem símbolo, 4 variantes |
| `wordmark-curto*.svg` | "Mutano" sem símbolo, 4 variantes |
| `logo-horizontal*.svg` | símbolo + "Mutano Contas", 4 variantes |
| `logo-compacto*.svg` | símbolo + "Mutano", 4 variantes |
| `icon.svg` | favicon de aba: tile preto + símbolo B versão pequena |
| `favicon.ico` | 16 e 32 = versão pequena; 48 = versão regular |
| `apple-icon.png` | 180×180, sem cantos (o iOS arredonda) |
| `icon-192.png`, `icon-512.png` | PWA "any" (tile com cantos) |
| `maskable-512.png` | PWA maskable (glifo a 95%; raio máx. medido 189,9 de 204,8 = zona segura de 40%) |
| `og-image.png` | 1200×630 |
| `twitter-image.png` | 1200×600 |
| `manifest.webmanifest` | referência; o app usa `src/app/manifest.ts` |

## 4. Cores da marca

| Papel | Hex | Observação |
|---|---|---|
| Marfim (marca em fundo escuro) | `#F4F1EA` | 18,6:1 sobre `#000` |
| Tinta (marca em fundo claro) | `#14130F` | 16,8:1 sobre `#F5F3EE` |
| Preto | `#000000` | fundo, tile do ícone |
| Mono preto / branco | `#000` / `#FFF` | só 1 cor |

A marca **não** usa verde/coral/âmbar (são só dinheiro). Nenhum azul.

## 5. Área de respeito e tamanho mínimo

- **Área de respeito:** em volta de qualquer logo, margem mínima = **espessura do C do símbolo × 2** (≈ 1/4 da altura do símbolo).
- **Tamanho mínimo:** símbolo 16px (use `icon.svg`); versão fina (`logo-mark*.svg`) ≥ 24px; wordmark curto ≥ 64px de largura; wordmark completo ≥ 120px; compacto ≥ 96px; horizontal ≥ 180px. Abaixo disso, só símbolo.
- Alinhamento: no horizontal, centro vertical do símbolo = centro da altura das maiúsculas do wordmark; espaço entre símbolo e wordmark ≥ 2/3 da largura do símbolo (nunca menos).

## 6. Usos proibidos

1. Não aplicar gradiente, brilho, sombra, glow ou vidro.
2. Não trocar a cor por verde, coral, âmbar ou azul; nem por marfim em fundo claro (usar tinta).
3. Não girar, inclinar, esticar ou mudar a proporção.
4. Não fechar o C, tirar o M, mover o M para fora do C nem encostá-lo no C.
5. Não redesenhar o wordmark em outra fonte nem em caixa-alta ("MUTANO CONTAS").
6. Não colocar sobre fundo de baixo contraste (< 4,5:1) nem sobre foto cheia sem versão mono.
7. Não adicionar moldura, balão, faísca, estrela, moeda, cifrão ou seta.
8. Não usar o símbolo como bullet, divisor ou padrão repetido.
9. Não usar emoji ou o símbolo dentro de texto corrido.
10. Não animar com giro, pulo ou pulso; no máximo fade (≤ 220 ms), respeitando `prefers-reduced-motion`.

## 7. Aplicações

- App/aba: `icon.svg` + `favicon.ico`. Tela inicial: tile `icon-512.png`; maskable em Android.
- Cabeçalho/sidebar: símbolo 24px + wordmark curto "Mutano" (`logo-compacto`) em SVG (marfim no escuro, tinta no claro).
- Login/cadastro: `logo-horizontal` com ~220px de largura, centralizado.
- Compartilhamento: `og-image.png` / `twitter-image.png`. O slogan deve ser sempre texto do `<meta>`, não embutido na imagem (as imagens não têm texto de propósito: evita fonte fora da marca).
