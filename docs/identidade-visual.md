# Identidade visual — Financeiro 2.0 (T14b)

Direção para a Onda W0 do plano T14a. Só documento; nenhum código do app foi alterado.
Nota: `docs/plano-redesign-amoled.md` ainda não existia na hora da escrita. Quando o Líder publicar, alinhar nomes de onda/arquivo na seção 10.

---

## 1. Conceito e personalidade

**Livro-caixa noturno.** Um caderno de contas impresso em preto: papel sem brilho, tinta marfim, números que parecem escritos com régua. Calmo, exato, adulto. O dinheiro é o assunto; a interface some.

- **Personalidade:** sóbria, precisa, discreta. Fala pouco, mostra o número certo.
- **Cor só quando significa algo.** Marfim é a tinta. Verde = entrou, coral = saiu, âmbar = atenção. Nada decorativo.
- **Hierarquia por tamanho e peso, não por caixa.** Menos cartões, mais espaço e linhas finas.

**3 referências de estética (não copiar marca):**
1. Cadernos contábeis / extratos impressos: colunas alinhadas, linhas finas, numeral como protagonista.
2. Instrumentos de painel de carro/relógio escuro (displays OLED): preto real, um só destaque, leitura de relance.
3. Design editorial suíço (grid rígido, tipografia grande, sem ornamento) aplicado a app.

**Crítica do que existe hoje**
| Hoje | Veredito |
|---|---|
| Preto puro `#000` no dark | Manter. É o melhor acerto (AMOLED, economia de bateria). |
| Cartão de vidro `backdrop-blur` em todo `.card` | **Descartar.** Blur em tudo = cara de template iOS/IA, custa GPU em celular fraco, e o preto já separa sozinho. |
| Botões em pílula translúcida (`.bg-brand-600` → vidro) | **Descartar como padrão.** Primário vira sólido marfim. Vidro só em 2 lugares (seção 5). |
| Regras `html.dark .bg-brand-*` e `button.border` em CSS global | **Descartar.** Sobrescrevem componente por seletor; fonte de bugs. Mover para as primitivas. |
| Azul `#7FA2FF` como marca | Descartar: azul-lavanda é o "azul de app de IA". Marca passa a ser marfim. |
| `StatTile` com borda esquerda colorida + ícone a 35% | **Descartar.** Clichê de dashboard. Número + rótulo bastam. |
| Raio 16px cartão / 999px botão (dark) vs 8px (claro) | Unificar: 14 cartão, 12 controle, pílula só em chips. |
| Instrument Sans + Plex Mono | Instrument serve; Plex Mono pesa visual em todo número. Ver seção 3. |
| Escala 5 tamanhos, tokens `--text-in/out/warn` AA | **Manter** a ideia e os nomes semânticos. |

---

## 2. Paleta AMOLED (tokens)

Princípios: fundo `#000`; superfícies sobem por **luminosidade**, não por blur; linhas em marfim com baixa opacidade; **acento único = marfim quente**; cor chroma reservada para significado financeiro.

Contrastes calculados (WCAG 2.x), texto sobre `#000 / #0A0A0B / #131315`:

| Token | Hex | Contraste (bg / s1 / s2) | Uso |
|---|---|---|---|
| `--bg` | `#000000` | — | fundo da página |
| `--surface` | `#0A0A0B` | — | cartão/lista (nível 1) |
| `--surface-2` | `#131315` | — | input, hover, sheet (nível 2) |
| `--surface-3` | `#1C1C1F` | — | pressed, chip ativo |
| `--text` | `#F4F1EA` | 18.6 / 17.5 / 16.5 | texto principal, números |
| `--text-muted` | `#A3A19B` | 8.1 / 7.7 / 7.2 | rótulos, secundário |
| `--text-subtle` | `#8A8882` | 5.9 / 5.6 / 5.2 | legendas, placeholder (AA) |
| `--acento` | `#F4F1EA` | 18.6 | botão primário, foco, item ativo |
| `--text-in` (entrou) | `#4FD6A0` | 11.5 / 10.8 / 10.1 | AA/AAA |
| `--text-out` (saiu) | `#FF7A6B` | 8.3 / 7.8 / 7.3 | AA/AAA |
| `--text-warn` (alerta) | `#F2B84B` | 11.7 / 11.1 / 10.4 | AA/AAA |
| `--text-info` | `#8FB0FF` | 9.8 / 9.3 / 8.7 | link/info raro |
| Texto preto sobre botão marfim | `#000` em `#F4F1EA` | 18.6 | AA/AAA |

Linhas e não-texto (precisa 3:1 só quando a linha É a informação, ex.: contorno de input):
- `--line`: `rgba(244,241,234,0.09)` — divisor decorativo (sem requisito).
- `--line-strong`: `rgba(244,241,234,0.22)` — contorno de botão secundário/chip.
- `--field-border`: `#6B6A66` — contorno de input em repouso, 3.9:1 sobre `#000` (atende 3:1 de componente de UI).
- Série de gráfico mínima 3:1 sobre `#000`: todas as cores semânticas acima passam (≥8:1).

**Regra de significado:** verde/coral/âmbar nunca decoram; aparecem em valor, seta e barra de status. Sinal `+`/`−` e rótulo sempre acompanham a cor (daltonismo).

**Versão clara (opcional, "papel"):**
| Token | Hex | Contraste sobre `#F5F3EE` / `#FFF` |
|---|---|---|
| `--bg` | `#F5F3EE` | — |
| `--surface` | `#FFFFFF` | — |
| `--surface-2` | `#EFEDE6` | — |
| `--text` / `--acento` | `#14130F` | 16.8 / 18.6 |
| `--text-muted` | `#55524B` | 7.0 / 7.8 |
| `--text-subtle` | `#6A675F` | 5.1 / 5.7 |
| `--text-in` | `#0A7A50` | 4.8 / 5.4 |
| `--text-out` | `#C23A2C` | 4.8 / 5.3 |
| `--text-warn` | `#8A5A00` | 5.3 / 5.9 |
| Texto `#F5F3EE` em botão `#14130F` | | 16.8 |

**Bloco pronto para o CSS** (substitui o bloco `:root` e `.dark` de cores; manter nomes legados como alias, ver seção 10):

```css
:root {
  --bg: #F5F3EE;
  --surface: #FFFFFF;
  --surface-2: #EFEDE6;
  --surface-3: #E6E3DA;
  --line: rgba(20, 19, 15, 0.10);
  --line-strong: rgba(20, 19, 15, 0.24);
  --field-border: #8C8980;
  --border: var(--line);

  --text: #14130F;
  --text-muted: #55524B;
  --text-subtle: #6A675F;
  --acento: #14130F;
  --on-acento: #F5F3EE;

  --text-in: #0A7A50;
  --text-out: #C23A2C;
  --text-warn: #8A5A00;
  --text-info: #2349C9;
  --in-soft: rgba(10, 122, 80, 0.10);
  --out-soft: rgba(194, 58, 44, 0.10);
  --warn-soft: rgba(138, 90, 0, 0.12);

  --shadow-card: 0 1px 0 rgba(20, 19, 15, 0.04);
  --shadow-overlay: 0 12px 40px rgba(20, 19, 15, 0.14);
}

.dark {
  --bg: #000000;
  --surface: #0A0A0B;
  --surface-2: #131315;
  --surface-3: #1C1C1F;
  --line: rgba(244, 241, 234, 0.09);
  --line-strong: rgba(244, 241, 234, 0.22);
  --field-border: #6B6A66;
  --border: var(--line);

  --text: #F4F1EA;
  --text-muted: #A3A19B;
  --text-subtle: #8A8882;
  --acento: #F4F1EA;
  --on-acento: #000000;

  --text-in: #4FD6A0;
  --text-out: #FF7A6B;
  --text-warn: #F2B84B;
  --text-info: #8FB0FF;
  --in-soft: rgba(79, 214, 160, 0.12);
  --out-soft: rgba(255, 122, 107, 0.12);
  --warn-soft: rgba(242, 184, 75, 0.12);

  --shadow-card: none;
  --shadow-overlay: 0 0 0 1px var(--line-strong), 0 24px 64px rgba(0, 0, 0, 0.9);
}
```

---

## 3. Tipografia

**Par de fontes (`next/font/google`):**
- **Hanken Grotesk** (variável 400–700): UI e títulos. Neutra, boa em corpo pequeno, suporta `tnum`. Substitui Instrument Sans.
- **IBM Plex Mono** (já carregada): **só** extrato/tabelas densas e códigos. Fora disso, números usam Hanken com `tnum`, para o saldo não parecer terminal.

```ts
// src/app/layout.tsx
import { Hanken_Grotesk, IBM_Plex_Mono } from "next/font/google";
const sans = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-sans-next", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono", display: "swap" });
```
Verificar na implementação que `font-variant-numeric: tabular-nums` realmente alinha os dígitos em Hanken; se não alinhar, fallback do saldo para `--font-mono` só nos dígitos.

**Escala (mobile / ≥768px):**
| Token | Mobile | Desktop | Peso | Tracking | Uso |
|---|---|---|---|---|---|
| `--text-hero` | 3rem/1 (48) | 4rem/1 (64) | 500 | -0.035em | **Saldo/total do mês** (um por tela) |
| `--text-display` | 1.75rem/2.125 | 2rem/2.375 | 600 | -0.02em | título de página, valor de card |
| `--text-heading` | 1.125rem/1.5 | 1.25rem/1.75 | 600 | -0.01em | seção |
| `--text-body` | 1rem/1.5 | 1rem/1.5 | 400 | 0 | texto |
| `--text-sub` | 0.875rem/1.25 | idem | 400/500 | 0 | secundário, linhas de lista |
| `--text-caption` | 0.75rem/1rem | idem | 500 | +0.04em | rótulo (caixa normal; **sem** uppercase em tudo) |

- **Dinheiro:** `font-variant-numeric: tabular-nums lining-nums; font-feature-settings: "tnum","lnum"`. Alinhar à direita em listas.
- **Saldo herói:** 48px/500 mobile. Centavos em `0.5em`, `--text-muted`, alinhados à linha de base (R$ e centavos pequenos, reais grandes). Sinal negativo `−` (U+2212), não hífen.
- Mínimo 16px em `input` (evita zoom do iOS). Nada abaixo de 12px.
- Remover `uppercase tracking-wider` dos `CardHeader` (hoje todo cartão grita em caixa-alta); usar `--text-caption` normal.

---

## 4. Forma e espaço

- **Grade 4/8:** espaçamentos 4, 8, 12, 16, 24, 32, 48. Gutter de tela 16 (mobile) / 24 (≥768) / 32 (≥1280). Largura útil máx. 1120px; coluna de leitura 640px.
- **Raio:** `--radius-sm 8` (chip pequeno, tag), `--radius-md 12` (input, botão, linha selecionável), `--radius-lg 16` (sheet, modal, grupo), pílula `999` **apenas** em chips de filtro e barra de progresso. Cartão = 16 só quando for superfície destacada; listas = grupo único com divisores, não cartão por linha.
- **Bordas, não sombras:** dark = `1px var(--line)`; claro = `1px var(--line)` + sombra de 1px. Nada de sombra difusa.
- **Menos cartões:** agrupe por seção com título + linhas e divisor (`border-top`). Cartão só para: hero do saldo, gráfico, ação pendente. Proibido cartão dentro de cartão.
- **Densidade:** linha de lista 56px (2 linhas: descrição+categoria / valor+data); tabela desktop 44px.
- **Alvos de toque ≥ 44×44px** (botão, linha clicável, ícone da barra inferior, checkbox "pago"). Ícone 20px dentro de área 44px. Espaço entre alvos ≥ 8px.
- Respeitar `env(safe-area-inset-*)` na barra inferior e em sheets (`padding-bottom: max(12px, env(safe-area-inset-bottom))`).

---

## 5. Botões e controles

**Variantes** (altura mobile 48, desktop 40, `sm` 36 só desktop; raio 12):
| Variante | Dark | Claro | Uso |
|---|---|---|---|
| `primary` | fundo `--acento` (marfim), texto `--on-acento` | fundo tinta, texto papel | 1 por tela (Salvar, Transferir) |
| `secondary` | fundo `--surface-2`, borda `--line-strong` | idem tons claros | ação comum |
| `ghost` | transparente, texto `--text`, hover `--surface-2` | idem | terciário, ícones |
| `danger` | contorno `--text-out`, texto `--text-out`; confirma preenchido só no diálogo | idem | excluir |
| `soft` (info) | fundo `--in-soft` / `--out-soft` conforme tom | idem | só se tiver tom financeiro |

**O jeito Apple sem exagero:** translucidez fica em **dois pontos**: (1) barra de navegação inferior e (2) sheet/modal sobre scrim. Tudo mais é sólido. Receita única de vidro:
```css
.glass { background: rgba(10,10,11,0.72); backdrop-filter: blur(20px) saturate(140%); border: 1px solid var(--line); }
@supports not (backdrop-filter: blur(1px)) { .glass { background: #0A0A0B; } }
```
Sem pílula em botões de ação; pílula só em chips.

**Estados:** hover (só `@media (hover:hover)`): sobe um nível de superfície / primário `opacity .92`; `:active`: `scale(.98)` + um nível mais escuro, 80ms; `:focus-visible`: anel 2px `--acento` com offset 2px (em marfim sobre preto = 18:1); `disabled`: opacidade .4 + `cursor:not-allowed` e sem hover; `loading`: rótulo troca por "Salvando…" e largura fixa (sem pulo de layout), `aria-busy`.

**Inputs:** altura 48, fundo `--surface-2`, borda `--field-border`, foco = borda `--acento` + anel 3px a 25%. Rótulo sempre visível acima (não só placeholder). Erro: borda e texto `--text-out` + mensagem + ícone (não só cor). Campo de valor: `inputmode="decimal"`, prefixo "R$" fixo, tnum, tamanho `--text-display`.

**Controles:** switch 44×28; checkbox "pago" com alvo de 44px; segmented control (Contas/Compartilhadas) em fundo `--surface-2`, item ativo `--surface-3` + texto `--text`, sem cor de marca.

---

## 6. Gráficos

Estilo "tinta fina": o dado é a imagem; o resto some.
- **Linha:** traço 1.75px, `stroke-linecap: round`, sem pontos (ponto só no último valor e no hover). Série principal marfim `#F4F1EA`; comparação (mês anterior/projeção) `#8A8882` tracejada `4 4`.
- **Área:** gradiente da cor da série de 14% a 0% de opacidade (único gradiente permitido, nunca de matiz diferente).
- **Barras:** largura 8–12px mobile, raio superior 4, espaço ≥ 50% da barra. Entrou `#4FD6A0`, saiu `#FF7A6B`; mês corrente cheio, anteriores a 55% de opacidade.
- **Grade:** só linhas horizontais, `var(--line)` (≈9%), no máximo 3–4; **sem** eixo Y desenhado, rótulos Y 12px `--text-subtle` alinhados à direita ou omitidos quando há valor direto. Eixo X: 4–6 rótulos (`seg`, `1 jan`).
- **Sem legenda pesada:** rotule direto na linha/barra (fim da série) ou use 1 linha de chips. Rosca/pizza só com ≤5 fatias, valor no centro, rótulo + percentual ao lado; prefira barras horizontais ordenadas.
- **Sparkline:** 64×24 (lista) a 100%×40 (hero), sem eixos, traço 1.5px; cor do último segmento = sinal (verde se subiu, coral se desceu) + seta/sinal em texto.
- **Tooltip:** painel `--surface-2` + `1px --line-strong`, raio 12, texto 12–14px com `tnum`; no toque, **press-and-hold** com linha-guia vertical fina e valor fixo no topo do gráfico (o dedo não esconde o dado). Haptic leve opcional.
- **Paleta de categorias em fundo preto** (todas ≥ 7:1, para ≥ 5 categorias; 6ª+ vira "Outros" cinza `#6B6A66`):
  `#F4F1EA` marfim · `#8FB0FF` azul-gelo · `#F2B84B` âmbar · `#4FD6A0` menta · `#C8A2FF` lilás-claro · `#FF9F7A` salmão.
  Sem neon, sem gradiente roxo→azul. Usar sufixo de textura/rótulo, não só cor.
- **Acessibilidade:** `role="img"` + `aria-label` resumo ("Gastos de março: R$ 3.200, 8% acima de fevereiro"); tabela de dados equivalente (`<details>`/visually-hidden) para leitores de tela; cor nunca é a única codificação (sinal, rótulo, padrão); contraste não-texto ≥ 3:1; animação de entrada respeita `prefers-reduced-motion`; alvo de toque do ponto ≥ 44px (hit-area invisível); valores sempre em `tnum`.

---

## 7. Navegação

**Mobile (principal):** barra inferior de **5 itens**, 56px + safe-area, vidro (`.glass`), ícone 24px + rótulo 11–12px. Itens: **Painel · Lançamentos · (+) · Contas · Mais**. O "+" é o único botão preenchido (marfim), centralizado, abre **bottom sheet** de novo lançamento (Saída/Entrada/Transferência). "Mais" abre sheet com Orçamento, Metas, Dívidas, Projeções, Insights, Recorrentes, Contas a pagar, Importar, Configurações. Item ativo: ícone e rótulo `--text`, indicador de 2px marfim acima; inativos `--text-subtle`.
- **Sheet:** alça 36×4, raio superior 16, scrim `rgba(0,0,0,.6)`, arrastar para fechar, foco preso, `Esc`/voltar fecha, altura máx. 90dvh, ação primária fixa no rodapé acima do teclado.
- **Gestos (aditivos, nunca únicos):** puxar para atualizar no Painel; deslizar linha de lançamento revela Editar/Excluir (e o mesmo existe em botão/menu); deslizar entre meses no cabeçalho com setas visíveis. Sem gesto escondido sem alternativa acessível.
- Cabeçalho de tela: título grande à esquerda (`--text-display`), seletor de mês como chip, rolagem esconde o título e mostra versão compacta.

**Desktop (≥1024px):** barra lateral esquerda de 232px, preta, itens de 40px com ícone 20px, ativo = fundo `--surface-2` + texto `--text`; "Novo lançamento" primário no topo; conteúdo em grade de 12 colunas, hero do saldo à esquerda e gráfico à direita; tabelas com cabeçalho fixo e atalhos de teclado (`N` novo, `/` busca, `[` `]` mês). Abaixo disso, mesma barra inferior do mobile (tablet incluso).

---

## 8. Movimento

- **Princípio:** movimento explica causa (algo entrou, algo mudou), nunca enfeita. Animar só `transform` e `opacity`.
- **Duração:** 80ms (pressed), 150ms (hover, foco, troca de cor), 220ms (entrada de item, troca de aba), 320ms (sheet/modal), gráfico 500ms uma única vez. Saída = 70% da entrada.
- **Easing:** `--ease-out: cubic-bezier(0.22, 1, 0.36, 1)` para entradas; `--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1)` para trocas; **sem bounce/elastic**.
- **Padrões:** saldo ao mudar faz contagem de dígitos (≤400ms, só no 1º carregamento do dia, não a cada render); listas entram com `translateY(6px)+opacity` escalonado 30ms (máx. 6 itens); sheet sobe 320ms; linha do gráfico desenha por `stroke-dashoffset`.
- **`prefers-reduced-motion: reduce`:** remover translate/scale/contagem/desenho; manter só fade ≤100ms ou troca instantânea; nada pisca. Sem loop infinito (skeleton usa pulso de opacidade lento e também respeita a regra).

```css
:root { --ease-out: cubic-bezier(0.22, 1, 0.36, 1); --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1); --dur-fast: 150ms; --dur-base: 220ms; --dur-sheet: 320ms; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; } }
```

---

## 9. 10 regras do que NUNCA fazer

1. **Nunca** gradiente roxo/azul, brilho neon, glow ou sombra colorida.
2. **Nunca** `backdrop-filter` em cartões/listas; vidro só na barra inferior e em sheets.
3. **Nunca** cartões todos iguais empilhados; agrupe com divisores e varie escala (hero ≠ lista).
4. **Nunca** cor sem significado financeiro; verde/coral/âmbar só em dinheiro e estado, sempre com sinal ou rótulo junto.
5. **Nunca** ícone de faísca/estrela/varinha, avatar de robô ou texto "IA mágica"; insight é frase com número e causa.
6. **Nunca** emoji como decoração ou ícone de categoria; use ícones de linha consistentes (lucide, traço 1.5).
7. **Nunca** dinheiro em fonte proporcional ou sem `tabular-nums`; nunca hífen como sinal negativo.
8. **Nunca** alvo de toque < 44px, texto < 12px, input < 16px ou contraste < 4.5:1 (3:1 para não-texto).
9. **Nunca** copy de marketing ("Transforme suas finanças!"); rótulos diretos ("Saldo", "A pagar em 3 dias").
10. **Nunca** animar propriedades de layout, usar bounce, ou ignorar `prefers-reduced-motion`; nunca esconder ação essencial atrás de gesto.

---

## 10. Como aplicar (Onda W0 do plano T14a)

**Ordem sugerida:** (a) tokens e fonte → (b) primitivas → (c) navegação → (d) gráficos; cada passo mergeável sozinho. Alinhar nomes com `docs/plano-redesign-amoled.md` quando publicado.

### 10.1 `src/app/globals.css`
1. **Substituir** os blocos `:root` e `.dark` de cor pelo bloco da seção 2. Manter **aliases legados** durante a migração, para não quebrar componentes existentes:
```css
:root, .dark {
  --paper: var(--bg); --nanquim: var(--acento); --entrou: var(--text-in); --saiu: var(--text-out);
  --atencao: var(--text-warn); --text-brand: var(--acento); --text-accent: var(--acento);
  --warning: var(--text-warn); --danger: var(--text-out);
  --color-money-in: var(--text-in); --color-money-out: var(--text-out);
  --color-money-in-soft: var(--in-soft); --color-money-out-soft: var(--out-soft);
  --color-warn-soft: var(--warn-soft);
  --btn-in: var(--text-in); --btn-out: var(--text-out); --btn-brand: var(--acento); --btn-accent: var(--acento);
}
```
2. **Remover** as regras globais de vidro: `html.dark .card {…}`, `html.dark .bg-brand-600/700/300 {…}`, `html.dark button.border…`, `html.dark a.border…` (o bloco inteiro "Tema escuro AMOLED: cartões e botões de vidro").
3. **`@theme`:** `--font-sans: var(--font-sans-next), ui-sans-serif, system-ui, sans-serif;` `--font-display: var(--font-sans);` remover `--font-serif`. Trocar `--color-brand-*` por escala neutra-quente (ou apontar `brand-600/700` para `--acento`, `brand-50/100` para `--surface-2/3`, para os `bg-brand-*` ainda não migrados não ficarem azuis). Raios: `--radius-sm 8px; --radius-md 12px; --radius-lg 16px; --radius-xl 16px`.
4. **Escala tipográfica:** acrescentar `--text-hero: 3rem; --text-hero--line-height: 1;` (e `@media (min-width:768px){ --text-hero: 4rem }`); ajustar `--text-display/heading` conforme seção 3.
5. **`.card`:** `background: var(--surface); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow-card);` (sem blur). Adicionar `.glass` (seção 5), `.tnum { font-variant-numeric: tabular-nums lining-nums; }` (tirar `font-family: var(--font-mono)` dela; criar `.mono` para Plex).
6. **`.input-base`:** `min-height: 48px; background: var(--surface-2); border: 1px solid var(--field-border); border-radius: 12px; font-size: 1rem;` foco: `border-color: var(--acento); box-shadow: 0 0 0 3px color-mix(in srgb, var(--acento) 25%, transparent)`; hover usa `--line-strong` (não `--color-brand-300`).
7. **Foco global:** manter `:focus-visible` com `--acento`, `outline-offset: 2px`, raio herdado (remover `border-radius: 8px` forçado).
8. Adicionar tokens de movimento (seção 8) e o bloco `prefers-reduced-motion`.
9. `html { color-scheme }` e `body` ficam; acrescentar `body { text-rendering: optimizeLegibility; }` e `-webkit-tap-highlight-color: transparent`.

### 10.2 Primitivas em `src/components/ui/*`
| Arquivo | Mudança |
|---|---|
| `button.tsx` | Reescrever `variants` com tokens (`primary: bg-[var(--acento)] text-[var(--on-acento)]`, `secondary`, `ghost`, `danger`); remover `dark:rounded-full dark:backdrop-blur-xl`; tamanhos `md: h-12 md:h-10 rounded-xl`, `sm: h-9 rounded-lg`, `icon: size-11`; `active:scale-[.98]`, `motion-reduce:transform-none`; manter `SubmitButton`. Mapear `soft` → fundo `--in-soft/--out-soft` ou `--surface-2`. |
| `card.tsx` | `Card` com `p-4 md:p-5`; `CardHeader` sem `uppercase tracking-wider` e sem `border-b` pesado (título `--text-heading`, subtítulo `--text-muted`). Criar `Section` (título + lista com divisores) para substituir pilhas de cartões. |
| `stat.tsx` | Remover `border-l-[3px]`, ícone a 35% e `StatTile` em cartão; virar bloco tipográfico: rótulo `--text-caption` + valor `--text-display` (ou `--text-hero` quando `hero`), sparkline opcional. Prop `color/icon` deprecada. |
| `money.tsx` | `tnum`, sinal `−`, centavos menores (`0.5em`, `--text-muted`) via prop `size="hero"`; cor por `--text-in/--text-out` só quando `tone`. |
| `progress.tsx` | Trilho `--surface-3`, barra 6px pílula, cor semântica (saiu = coral, ok = menta, aviso = âmbar); `role="progressbar"` com valores. |
| `field.tsx` | Altura 48, rótulo visível, erro com ícone + `aria-describedby`. |
| `hint.tsx` | Fundo `--warn-soft/--in-soft/--out-soft`, sem borda colorida pesada; ícone de linha. |
| `empty.tsx` | Sem ilustração decorativa; frase direta + 1 botão primário. |
| `confirm-dialog.tsx` | Usar `.glass`/sheet no mobile (sobe de baixo), modal centralizado no desktop; foco preso; `Esc` fecha. |
| **novos** | `bottom-nav.tsx` (seção 7), `sheet.tsx`, `chart-*.tsx` (linha/barra/sparkline com tokens da seção 6), `segmented.tsx`. |

### 10.3 `src/app/layout.tsx` e `(app)/layout.tsx`
Trocar `Instrument_Sans` por `Hanken_Grotesk` (`variable: "--font-sans-next"`), manter `IBM_Plex_Mono`; incluir `<meta name="theme-color" content="#000000">` no dark; casca do app com `BottomNav` (<1024px) e sidebar (≥1024px).

### 10.4 Condição de pronto da W0
- Dark: nenhum `backdrop-filter` fora de `.glass`; botão primário marfim; Painel mostra saldo em `--text-hero`.
- `grep -R "bg-brand-\|text-brand-" src` migrado ou mapeado pelos aliases; sem regressão visual no claro.
- Contraste conferido nas 6 telas principais em 360×640, 390×844, 1280×720, 1366×768, 1440×900, 1920×1080 (regra de HD do projeto); alvos ≥44px; `prefers-reduced-motion` testado.
