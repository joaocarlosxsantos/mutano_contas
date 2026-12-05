# Plano de Redesign AMOLED e Mobile First — Financeiro 2.0 (Modo Híbrido)

> **Documento:** `docs/plano-redesign-amoled.md`  
> **Status:** Planejamento arquitetural revisado (T14c). Alinhado a `docs/identidade-visual.md` (T14b) e à decisão do dono (modo híbrido). Somente documento; nenhum código do aplicativo é alterado nesta etapa.  
> **Conceito Norteador:** Livro-caixa noturno. Preto absoluto AMOLED (`#000000`), superfícies sólidas discretas com linhas finas de marfim, acento único marfim quente (`#F4F1EA`), cores semânticas exclusivas para valor financeiro (menta, coral, âmbar). Efeitos de vidro translúcido estilo Apple (*liquid glass*) estritamente delimitados à barra de navegação inferior (`bottom-nav`), sheets modais e botões de ação principal (CTA); cartões, listas e gráficos são **100% sólidos e sem desfoque**.  
> **Resoluções e Ergonomia:** Foco prioritário em Mobile First (`360x640`, `390x844`) com alvos de toque $\ge 44\times 44$px e ausência de rolagem horizontal, além de suporte pleno a telas HD/FHD Desktop (`1280x720`, `1366x768`, `1440x900`, `1920x1080`).

---

## 1. Inventário Completo de Telas e Componentes Compartilhados

Mapeamento completo das **17 rotas/telas** em `src/app` e **componentes compartilhados** em `src/components`:

| # | Rota / Arquivo Principal | Função e Superfície | Tipo no Livro-Caixa Noturno |
| :- | :--- | :--- | :--- |
| **01** | `src/app/page.tsx` | Landing Page pública de apresentação e conversão | Vitrine sóbria editorial / CTA marfim |
| **02** | `src/app/login/page.tsx` | Login (`login-form.tsx`) | Superfície sólida de entrada / Teclado mobile |
| **03** | `src/app/cadastro/page.tsx` | Cadastro de usuário (`register-form.tsx`) | Superfície sólida de entrada / Teclado mobile |
| **04** | `src/app/onboarding/page.tsx` | Boas-vindas e calibração 50/30/20 (`onboarding-form.tsx`) | Fluxo guiado em superfície sólida |
| **05** | `src/app/(app)/painel/page.tsx` | Dashboard principal (Hero Sobrou 48/64px, fluxo, saúde) | Livro-caixa resumo / Tipografia protagonista |
| **06** | `src/app/(app)/lancamentos/page.tsx` | Lançamentos de transações (`transaction-list.tsx`, split, transfer) | Livro-caixa / Lista com divisores finos |
| **07** | `src/app/(app)/contas/page.tsx` | Saldos das contas e cartões (`account-list.tsx`) | Relação de disponibilidades / Linhas sólidas |
| **08** | `src/app/(app)/contas-a-pagar/page.tsx` | Contas a pagar e faturas (`bill-list.tsx`, `bills-tabs.tsx`) | Livro de obrigações / Alvos de toque $\ge 44$px |
| **09** | `src/app/(app)/recorrentes/page.tsx` | Regras automáticas (`rule-list.tsx`, `rule-composer.tsx`) | Listagem com divisores / Ações rápidas |
| **10** | `src/app/(app)/metas/page.tsx` | Metas e reserva de emergência (`goal-card.tsx`, `emergency-panel.tsx`) | Barras semânticas sobre superfícies sólidas |
| **11** | `src/app/(app)/orcamento/page.tsx` | Limites por categoria (`budget-list.tsx`, `budget-starters.tsx`) | Alocação contábil / Inputs adaptados a mobile |
| **12** | `src/app/(app)/dividas/page.tsx` | Simulador de quitação (`debt-list.tsx`, `payoff-planner.tsx`) | Estudo comparativo / Cards mobile empilhados |
| **13** | `src/app/(app)/projecoes/page.tsx` | Cenários e juros compostos (`projection-studio.tsx`) | Estúdio com gráfico tinta fina e controles |
| **14** | `src/app/(app)/insights/page.tsx` | Análise de ritmo, comparativos e anomalias | Balanço mensal em prosa e números exatos |
| **15** | `src/app/(app)/importar/page.tsx` | Importação OFX/CSV (`import-wizard.tsx`, `import-history.tsx`) | Conferência: cards em mobile / tabela em desktop |
| **16** | `src/app/(app)/configuracoes/page.tsx` | Perfil, categorias e backup (`accounts-panel`, `categories-panel`) | Ajustes cadastrais em listas compactas |
| **17** | `src/app/(app)/configuracoes/integracao/page.tsx` | Painel Open Finance Pluggy (`panel.tsx`, modal de sincronização) | Gestão de conexões / Dialog em sheet no mobile |

### Componentes Compartilhados Mapeados:
* **Shell & Navegação:** `Sidebar` (`sidebar.tsx`), `PageHeader` (`page-header.tsx`), `MonthSwitcher` (`month-switcher.tsx`), `ThemeToggle` (`theme-toggle.tsx`), `BottomNav` (*novo em `bottom-nav.tsx`*), `Sheet` (*novo em `sheet.tsx`*), Layouts (`src/app/layout.tsx`, `src/app/(app)/layout.tsx`).
* **Primitivas de UI (`src/components/ui/`):** `Button` / `SubmitButton` (`button.tsx`), `Card` / `CardHeader` / `Section` (`card.tsx`), `ConfirmDialog` (`confirm-dialog.tsx`), `Field` / `Input` / `Select` / `Textarea` (`field.tsx`), `Hint` (`hint.tsx`), `Money` (`money.tsx`), `Progress` (`progress.tsx`), `Stat` (`stat.tsx`), `EmptyState` (`empty.tsx`).
* **Gráficos (`src/components/charts/`):** `palette.ts`, `tooltip.tsx`, `monthly-flow.tsx`, `category-bars.tsx`, `projection-chart.tsx`.

---

## 2. Diagnóstico: Destoamentos do Livro-Caixa Noturno e Falhas Mobile

### 2.1 Shell de Navegação e Estrutura
* **`Sidebar` (`src/components/sidebar.tsx`):**
  * *Destoamento:* No desktop, utiliza cinzas genéricos e classes de vidro pesadas. Na nova identidade, deve ser preta sólida (`#000000`), com divisor lateral em marfim a 9% (`1px solid var(--line)`), itens em 40px e estado ativo em `--surface-2` (`#131315`) com texto `--text` (`#F4F1EA`).
  * *Falha Mobile:* Em telas móveis, o menu hambúrguer no topo obriga o uso com as duas mãos e possui alvos de toque minúsculos (36px). Solução: substituir a gaveta truncada pela barra inferior de 5 itens (`BottomNav`) e mover destinos secundários para um Bottom Sheet deslizante.
* **`PageHeader` (`src/components/page-header.tsx`):**
  * *Destoamento:* Borda inferior rígida; no mobile, o título quebra de forma desordenada ao dividir a linha com seletores. Deve adotar `--text-display` à esquerda, sem caixa-alta agressiva.
* **`MonthSwitcher` (`src/components/month-switcher.tsx`):**
  * *Destoamento e Mobile:* Botões de avançar/voltar possuem alvos de apenas 36px (< 44px). Deve ser um chip compacto com botões de 44px e rótulo em números tabulares (`tnum`).

### 2.2 Primitivas de UI (`src/components/ui/`)
* **`Card` e Superfícies (`card.tsx`):**
  * *Destoamento Crítico (Sem Vidro):* O CSS antigo forçava `backdrop-filter: blur(24px)` e fundos translúcidos em todos os `.card`. Conforme a decisão do dono, **cartões e listas são superfícies sólidas**: fundo `--surface` (`#0A0A0B`), borda fina `1px solid var(--line)`, sem qualquer desfoque de vidro.
  * *Excesso de Cartões:* Reduzir cartões aninhados; listas passam a ser agrupadas em uma única superfície contínua (`Section`) com divisores internos finos.
* **`Button` (`button.tsx`):**
  * *Modo Híbrido:* 
    * **Ações principais / CTAs:** Estilo Apple translúcido com acabamento refinado (`.glass-cta`: fundo translúcido controlado, borda sutil, foco preciso).
    * **Botão Primário de Formulário:** Sólido marfim (`background: var(--acento); color: var(--on-acento)`), garantindo contraste de 18.6:1 sobre o preto.
    * **Secundários e Terciários:** Contorno fino (`--line-strong`) sobre superfície sólida ou transparentes (`ghost`).
    * **Forma:** Raio 12px padrão (`rounded-xl`). Proibido formato pílula (`rounded-full`) em botões de ação comum (pílula reservada apenas para chips de filtro e barras de status). Altura mobile mínima de 48px e desktop de 40px.
* **`Field`, `Input`, `Select`, `Textarea` (`field.tsx`):**
  * *Mobile:* Altura mínima de 48px (`min-h-[48px]`), fonte de 16px no mobile para eliminar o auto-zoom do iOS Safari, fundo sólido `--surface-2` (`#131315`), borda de repouso `--field-border` (`#6B6A66`, contraste 3.9:1) e anel de foco em marfim a 25%.
* **`Money` (`money.tsx`):**
  * *Tipografia:* Obrigatório uso de `font-variant-numeric: tabular-nums lining-nums`. Sinal negativo matemático `−` (U+2212) em vez de hífen comum `-`. Para o saldo principal (hero), suporte à prop `size="hero"` (48px mobile / 64px desktop) com centavos reduzidos a `0.5em` na cor `--text-muted`.
* **`Stat` (`stat.tsx`):**
  * *Destoamento:* Eliminar faixas laterais coloridas de 3px e ícones decorativos transparentes. O bloco vira editorial: rótulo sóbrio em `--text-caption` + número expressivo em `--text-display` ou `--text-hero`.
* **`ConfirmDialog` e Modais (`confirm-dialog.tsx`):**
  * *Modo Híbrido:* No mobile abre como **Bottom Sheet com efeito de vidro Apple** (`.glass`, blur de 20px, scrim escuro e alça de toque de 36×4px). No desktop, centralizado como diálogo sólido elegante sobre scrim escurecido.

### 2.3 Telas Operacionais e Ingestão
* **Painel (`/painel`):** Saldo Hero em 48px (mobile) e 64px (desktop). Divisão dos blocos Entrou/Saiu sem corte de centavos em telas de 360px.
* **Lançamentos (`/lancamentos`):** Eliminar o `<select>` de categoria inline de 24px que gera cliques errados no celular. No mobile, a linha de lançamento (mínimo 56px de altura) abre uma sheet de edição ou permite seleção direta com alvos $\ge 44$px.
* **Importar (`/importar`):** Eliminar a tabela com `min-w-[800px]` no mobile. Substituir por cartões individuais compactos com alvos de checkbox de 44px quando a largura da tela for inferior a 768px.
* **Configurações & Integração Open Finance (`/configuracoes/integracao`):** Eliminar classes utilitárias fora da paleta (substituir `text-emerald-600` e `text-rose-600` por `var(--text-in)` e `var(--text-out)`). Modal de conexão convertido em Sheet com vidro Apple.

---

## 3. Gráficos: Conceito "Tinta Fina" e Tooltips Sólidos (Sem Vidro)

Conforme a decisão do dono, **os gráficos não usam tokens de vidro**. A interface gráfica desaparece para valorizar a informação numérica exata:

### 3.1 Linhas, Grades e Eixos
1. **Linhas e Séries:**
   * Espessura de traço fina e precisa: `1.75px`, `stroke-linecap: round`.
   * Série principal em marfim quente (`#F4F1EA`).
   * Série de comparação (mês anterior ou projeção) em cinza sutil (`#8A8882`) tracejada `4 4`.
   * Sem pontos espalhados pela linha; ponto visível apenas no último dado consolidado e sob foco/hover.
2. **Grade Quase Invisível:**
   * Linhas horizontais discretas (máximo 3 a 4 linhas) utilizando `var(--line)` (opacidade de ~9% sobre `#000000`) com `strokeDasharray="3 3"`.
   * Eixos sem linha desenhada contínua (`axisLine={false}`). Rótulos do eixo Y alinhados à direita em 12px `--text-subtle` ou omitidos quando os valores já estiverem indicados diretamente.
3. **Áreas e Barras:**
   * Gráficos de área (`ProjectionChart`) com gradiente suave da própria cor da série (máximo de 14% de opacidade no topo até 0% na base). Proibido gradientes de matizes diferentes (roxo para azul, etc.).
   * Barras (`MonthlyFlowChart`, `CategoryBars`): largura de 8–12px no mobile, raio superior sutil de 4px (`radius={[4, 4, 0, 0]}`). Cores semânticas sólidas: Entrou (`#4FD6A0`), Saiu (`#FF7A6B`).

### 3.2 Tooltips Sólidos e Ergonomia Mobile
* **Tooltip Sólido (Sem Vidro):**
  * O componente `MoneyTooltip` (`src/components/charts/tooltip.tsx`) passa a ter painel **sólido** sobreposto:
    ```tsx
    className="rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] px-3.5 py-2 shadow-xl"
    ```
  * Fundo sólido `#131315`, borda fina em marfim a 22%, raio 12px e tipografia com números tabulares (`tnum`). Nenhum desfoque (*backdrop-blur*) é aplicado ao tooltip.
* **Interação no Toque (Mobile):**
  * Em telas móveis, interação por pressão (*press-and-hold*) com linha-guia vertical fina. O valor numérico é exibido no topo do gráfico ou diretamente no card, impedindo que o polegar do usuário tampe os dados.
  * No `MonthlyFlowChart`, remoção da margem lateral fixa de 88px (`margin={{ right: 88 }}`) em telas $< 640$px para evitar o achatamento do gráfico em telas de 360px.

### 3.3 Paleta de Categorias Sobre Preto Absoluto
Paleta calibrada para legibilidade máxima em fundo preto puro `#000000` (todas as cores atendem contraste $\ge 7:1$ para dados categóricos):
* `--chart-cat-1`: `#F4F1EA` (Marfim essencial)
* `--chart-cat-2`: `#8FB0FF` (Azul-gelo)
* `--chart-cat-3`: `#F2B84B` (Âmbar caloroso)
* `--chart-cat-4`: `#4FD6A0` (Menta vivo)
* `--chart-cat-5`: `#C8A2FF` (Lilás suave)
* `--chart-cat-6`: `#FF9F7A` (Salmão claro)
* `--chart-cat-other`: `#6B6A66` (Cinza neutro para agrupamento "Outros")

---

## 4. Plano de Execução em Ondas Ordenadas (W0 a W4)

```
┌────────────────────────────────────────────────────────────────────────┐
│  W0: Tokens Livro-Caixa Noturno, Tipografia Hanken e Primitivas       │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┘
│  W1: Shell, Sidebar Sólida, Bottom Nav de Vidro e Sheets Mobile        │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┘
│  W2: Gráficos Tinta Fina, Tooltips Sólidos e Ajuste de 360px          │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┘
│  W3: Migração das Telas por Domínio (W3a Núcleo, W3b Plan, W3c Ingest) │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┘
│  W4: QA Visual, Acessibilidade WCAG e Validação Multi-Resolução       │
└────────────────────────────────────────────────────────────────────────┘
```

---

### Onda W0: Tokens Livro-Caixa Noturno, Tipografia Hanken e Primitivas de UI
* **Objetivo:** Estabelecer a base formal do design system com os tokens do livro-caixa noturno, tipografia com Hanken Grotesk e Plex Mono, eliminação total do vidro em cartões e criação dos componentes de controle híbridos.
* **Esforço:** **M** (Médio)
* **Agente Sugerido:** **Codex Líder** ou **Codex Dev**
* **Arquivos-Alvo:**
  1. `src/app/globals.css`
  2. `src/app/layout.tsx`
  3. `src/components/ui/button.tsx`
  4. `src/components/ui/card.tsx`
  5. `src/components/ui/field.tsx`
  6. `src/components/ui/money.tsx`
  7. `src/components/ui/stat.tsx`
  8. `src/components/ui/progress.tsx`
  9. `src/components/ui/hint.tsx`
  10. `src/components/ui/confirm-dialog.tsx`
* **Lista Exata de Tokens e Regras no `globals.css`:**
  ```css
  /* Definição das variáveis de cor do Livro-Caixa Noturno */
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

  /* Aliases de compatibilidade durante a migração */
  :root, .dark {
    --paper: var(--bg);
    --nanquim: var(--acento);
    --entrou: var(--text-in);
    --saiu: var(--text-out);
    --atencao: var(--text-warn);
    --text-brand: var(--acento);
    --text-accent: var(--acento);
    --warning: var(--text-warn);
    --danger: var(--text-out);
    --color-money-in: var(--text-in);
    --color-money-out: var(--text-out);
    --color-money-in-soft: var(--in-soft);
    --color-money-out-soft: var(--out-soft);
    --color-warn-soft: var(--warn-soft);
    --btn-in: var(--text-in);
    --btn-out: var(--text-out);
    --btn-brand: var(--acento);
    --btn-accent: var(--acento);
  }

  /* Efeito de Vidro Delimitado (Somente Bottom Nav, Sheets e Botões CTA) */
  .glass {
    background: rgba(10, 10, 11, 0.75);
    backdrop-filter: blur(20px) saturate(140%);
    -webkit-backdrop-filter: blur(20px) saturate(140%);
    border: 1px solid var(--line);
  }

  .glass-cta {
    background: rgba(244, 241, 234, 0.12);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    border: 1px solid var(--line-strong);
    color: var(--text);
  }

  /* Tipografia tabular e controle de movimento */
  .tnum {
    font-variant-numeric: tabular-nums lining-nums;
    font-feature-settings: "tnum", "lnum";
  }
  ```
* **Alterações nas Primitivas de Componentes:**
  * `button.tsx`: Remoção do `dark:backdrop-blur-xl` e `dark:rounded-full` em botões comuns. Variantes `primary` (fundo marfim sólido `--acento`), `secondary` (borda `--line-strong` e fundo `--surface-2`), `ghost` (transparente), `danger` (borda `--text-out`) e nova variante `cta` (vidro estilo Apple para chamadas principais). Alturas: mobile `h-12` (48px), desktop `h-10` (40px).
  * `card.tsx`: Classe `.card` puramente sólida (`background: var(--surface); border: 1px solid var(--line)`). Criação do wrapper `Section` para listas com divisores finos.
  * `field.tsx`: `.input-base` com altura mínima de 48px, texto de 16px no mobile, fundo `--surface-2`, borda `--field-border`.
  * `money.tsx`: Inclusão da prop `size="hero"`, centavos com `0.5em` e cor `--text-muted`, caractere `−` para valores negativos.
  * `stat.tsx`: Substituição dos cartões genéricos com faixas coloridas por blocos tipográficos contábeis.
* **Critério de Aceite Verificável:**
  * O comando `npm run verify` executa sem erros de lint, tipos ou compilação.
  * `grep -i "backdrop-filter" src/components/ui/card.tsx` retorna vazio (nenhum vidro em cartões).
  * Inspecionados no navegador, botões comuns e inputs possuem altura $\ge 44$px em resoluções mobile.
  * Botão primário exibe contraste verificado de 18.6:1 (marfim sobre preto puro).

---

### Onda W1: Shell de Navegação, Bottom Nav de Vidro e Sheets Mobile
* **Objetivo:** Implementar a arquitetura ergonômica de navegação, com barra inferior translúcida estilo Apple para mobile e barra lateral sólida para desktop.
* **Esforço:** **G** (Grande)
* **Agente Sugerido:** **Codex Dev**
* **Arquivos-Alvo:**
  1. `src/components/bottom-nav.tsx` *(novo arquivo)*
  2. `src/components/sheet.tsx` *(novo arquivo)*
  3. `src/components/sidebar.tsx`
  4. `src/components/page-header.tsx`
  5. `src/components/month-switcher.tsx`
  6. `src/app/(app)/layout.tsx`
* **Entregas Específicas:**
  1. **`BottomNav` (`bottom-nav.tsx`):**
     * Barra inferior fixa para dispositivos móveis (`lg:hidden`).
     * Estilizada com a classe `.glass` (fundo translúcido `rgba(10, 10, 11, 0.75)`, blur de 20px, borda superior `1px solid var(--line)`).
     * 5 itens essenciais com área de toque de $56\times 48$px: **Painel**, **Lançamentos**, **(+) Novo**, **Contas**, **Mais**.
     * O botão central **(+)** é preenchido em marfim sólido ou CTA translúcido e aciona o Bottom Sheet de novo lançamento rápido.
     * Suporte integral à área segura inferior (`pb-[max(12px,env(safe-area-inset-bottom))]`).
  2. **`Sheet` (`sheet.tsx`):**
     * Componente reutilizável de gaveta inferior com animação fluida (320ms `--ease-out`), alça superior (*grab handle* de 36×4px), scrim escurecido e efeito `.glass`. Foco preso e fechamento por gesto de arrasto ou `Escape`.
  3. **`Sidebar` (`sidebar.tsx`):**
     * Em desktop ($\ge 1024$px): barra lateral sólida preta (`#000000`) com divisória fina `var(--line)` e itens com 40px de altura.
  4. **`MonthSwitcher` e `PageHeader`:**
     * `MonthSwitcher` ajustado para formato de chip contábil com alvos de toque de 44px e navegação fluida de meses.
     * `PageHeader` com espaçamento responsivo, sem quebras indesejadas em telas de 360px.
* **Critério de Aceite Verificável:**
  * Em viewports de 360×640 e 390×844 no Chrome DevTools, a barra inferior está visível e ancorada na base da tela, com padding inferior preventivo no conteúdo para evitar sobreposições.
  * O menu hamburguer do topo é removido no mobile em favor do BottomNav.
  * Todos os itens clicáveis do BottomNav e do MonthSwitcher medem no mínimo $44\times 44$px de área tocável real.

---

### Onda W2: Gráficos "Tinta Fina", Tooltips Sólidos e Ajuste de 360px
* **Objetivo:** Adequar todos os componentes gráficos da pasta `src/components/charts/` para o conceito de tinta fina sobre preto absoluto `#000000`, eliminando qualquer token de vidro em gráficos e tooltips.
* **Esforço:** **P** (Pequeno)
* **Agente Sugerido:** **Codex Dev** ou **Antigravity**
* **Arquivos-Alvo:**
  1. `src/components/charts/palette.ts`
  2. `src/components/charts/tooltip.tsx`
  3. `src/components/charts/monthly-flow.tsx`
  4. `src/components/charts/category-bars.tsx`
  5. `src/components/charts/projection-chart.tsx`
* **Entregas Específicas:**
  1. **`palette.ts`:**
     * Aplicação das cores da paleta de alto contraste sobre `#000000` (todas $\ge 7:1$).
     * Token de grade sutil: `grid: "rgba(244, 241, 234, 0.09)"` com linhas pontilhadas discretas.
  2. **`tooltip.tsx` (`MoneyTooltip`):**
     * Substituição de qualquer efeito de vidro por container **sólido** (`bg-[#131315] border border-[var(--line-strong)] rounded-xl p-3`).
     * Exibição de valores com `.tnum` e rótulo claro em marfim.
  3. **`monthly-flow.tsx` e `category-bars.tsx`:**
     * Remoção da margem fixa lateral de 88px em telas $< 640$px (`margin={{ right: 8 }}` no mobile).
     * Barras com cantos discretos de 4px (`radius={[4, 4, 0, 0]}`).
     * Altura adaptativa: `h-56` no mobile e `h-72` no desktop.
  4. **`projection-chart.tsx`:**
     * Traços finos de 1.75px e gradiente de área sóbrio (máximo 14% de opacidade no topo, convergindo para 0% no fundo preto puro).
* **Critério de Aceite Verificável:**
  * O arquivo `tooltip.tsx` não contém classes `backdrop-blur` ou translucidez difusa.
  * Ao simular a tela em largura de 360px, nenhum gráfico estoura a largura horizontal nem apresenta barra de rolagem horizontal no container pai.
  * A suíte de testes de gráficos continua 100% verde (`npm test -- src/components/charts`).

---

### Onda W3: Migração Visual das Telas por Grupo de Domínio

#### Onda W3a: Núcleo Operacional do Mês
* **Telas:** Painel (`/painel`), Lançamentos (`/lancamentos`), Saldos (`/contas`), Contas a Pagar (`/contas-a-pagar`).
* **Esforço:** **G** (Grande)
* **Agente Sugerido:** **Codex Dev**
* **Arquivos-Alvo:**
  * `src/app/(app)/painel/page.tsx` e cartões internos (`health-card.tsx`, `budget-card.tsx`, etc.)
  * `src/app/(app)/lancamentos/page.tsx`, `transaction-list.tsx`, `split-dialog.tsx`, `transfer-dialog.tsx`
  * `src/app/(app)/contas/page.tsx`, `account-list.tsx`
  * `src/app/(app)/contas-a-pagar/page.tsx`, `bill-list.tsx`, `bills-tabs.tsx`
* **Entregas Específicas:**
  * **Painel:** Saldo do mês em destaque herói (`--text-hero`: 48px no mobile / 64px no desktop) com centavos tabulares reduzidos. Grade de 3 colunas reorganizada para layout responsivo que não quebra valores em 360px.
  * **Lançamentos:** Linhas de transação contábeis (altura 56px) com separador de dia fino. Toque na linha em mobile abre Bottom Sheet de edição e categorização (eliminando o `<select>` de 24px inline). Botões de exclusão e divisão com alvos $\ge 44$px.
  * **Contas & Contas a Pagar:** Listas sólidas agrupadas com divisores em marfim a 9%. Abas de contas a pagar (`BillsTabs`) em estilo contínuo sóbrio.
* **Critério de Aceite Verificável:**
  * Todas as superfícies de cartões e listas exibem fundos pretos/sólidos sem vidro.
  * Em tela de 360px, é possível navegar, alterar status de conta a pagar e categorizar transações sem erros de toque.

#### Onda W3b: Planejamento, Metas e Estratégia
* **Telas:** Orçamento (`/orcamento`), Metas (`/metas`), Projeções (`/projecoes`), Recorrentes (`/recorrentes`), Dívidas (`/dividas`), Insights (`/insights`).
* **Esforço:** **G** (Grande)
* **Agente Sugerido:** **Antigravity** ou **Codex Dev**
* **Arquivos-Alvo:**
  * `src/app/(app)/orcamento/page.tsx`, `budget-list.tsx`, `budget-starters.tsx`
  * `src/app/(app)/metas/page.tsx`, `goal-card.tsx`, `emergency-panel.tsx`
  * `src/app/(app)/projecoes/page.tsx`, `projection-studio.tsx`
  * `src/app/(app)/recorrentes/page.tsx`, `rule-list.tsx`, `rule-composer.tsx`
  * `src/app/(app)/dividas/page.tsx`, `debt-list.tsx`, `payoff-planner.tsx`
  * `src/app/(app)/insights/page.tsx`
* **Entregas Específicas:**
  * **Orçamento & Metas:** Barras de progresso semânticas finas (6px) sobre trilho `--surface-3`. Inputs monetários formatados em `inputmode="decimal"` com prefixo fixo "R$".
  * **Dívidas & Projeções:** Conversão da tabela rígida de simulação Bola de Neve vs Avalanche em cards mobile empilháveis para larguras $< 768$px. Painel de parâmetros de projeção reordenado para manter o gráfico visível na viewport inicial.
  * **Insights:** Blocos editoriais sóbrios com comparativos percentuais e frases explicativas sem ícones decorativos ou jargões de IA.
* **Critério de Aceite Verificável:**
  * Os simuladores de dívidas e projeções operam sem transbordamento em 360px de largura.
  * Zero ocorrência de classes de vidro difuso em cartões ou fundos de listas.

#### Onda W3c: Ingestão, Configurações, Integração e Autenticação
* **Telas:** Importar (`/importar`), Configurações (`/configuracoes`), Integração Open Finance (`/configuracoes/integracao`), Landing Page (`/`), Login (`/login`), Cadastro (`/cadastro`), Onboarding (`/onboarding`).
* **Esforço:** **G** (Grande)
* **Agente Sugerido:** **Codex Dev** ou **Codex Líder**
* **Arquivos-Alvo:**
  * `src/app/(app)/importar/page.tsx`, `import-wizard.tsx`, `import-history.tsx`
  * `src/app/(app)/configuracoes/page.tsx`, `accounts-panel.tsx`, `categories-panel.tsx`
  * `src/app/(app)/configuracoes/integracao/page.tsx`, `panel.tsx`
  * `src/app/page.tsx`, `src/app/login/page.tsx`, `src/app/cadastro/page.tsx`, `src/app/onboarding/page.tsx`
* **Entregas Específicas:**
  * **Importar:** Layout duplo responsivo na etapa de conferência — tabela densa para $\ge 768$px e cartões de conferência individuais compactos para $< 768$px, eliminando a tabela de `min-w-[800px]`.
  * **Integração Open Finance:** Eliminação de todas as classes com cores fixas fora dos tokens semânticos. Modal de sincronização adaptado para Bottom Sheet no mobile.
  * **Landing Page, Login, Cadastro e Onboarding:** Tipografia editorial nobre, superfícies sólidas com bordas finas e botões de chamada primária (CTA) em marfim ou vidro translúcido Apple.
* **Critério de Aceite Verificável:**
  * Fluxo completo de importação de arquivo OFX pode ser executado em tela de 360×640 sem scroll horizontal.
  * Nenhuma classe `text-rose-600` ou `text-emerald-600` residual encontrada nos arquivos de integração.

---

### Onda W4: Homologação Visual, QA Responsivo e Acessibilidade (QA & Verification)
* **Objetivo:** Auditoria integral em todos os dispositivos-alvo, validação de critérios WCAG AA e integridade técnica absoluta.
* **Esforço:** **M** (Médio)
* **Agente Sugerido:** **Haiku** ou **Codex Líder**
* **Matriz de Resoluções Obrigatórias:**
  * **Mobile Pequeno:** `360x640` (Viewport mínima Android)
  * **Mobile Padrão:** `390x844` (iPhone moderno)
  * **Desktop HD Comum:** `1280x720` e `1366x768`
  * **Desktop FHD / Pro:** `1440x900` e `1920x1080`
* **Checklist de Verificação:**
  1. **Contraste e Cores (WCAG 2.x):**
     * Textos regulares: contraste $\ge 4.5:1$ sobre qualquer superfície (`#000000`, `#0A0A0B`, `#131315`).
     * Texto principal marfim e números hero: contraste $\ge 16:1$.
     * Elementos de controle e bordas de inputs: contraste $\ge 3:1$.
  2. **Ergonomia de Toque:**
     * 100% dos botões, links, seletores e itens do BottomNav medem no mínimo $44\times 44$px de área de toque real.
     * Nenhum input no mobile possui tamanho de fonte menor que 16px (zero auto-zoom no iOS).
  3. **Zero Regressão de Layout:**
     * Nenhuma barra de rolagem horizontal não intencional em qualquer uma das 17 rotas.
     * Inputs e botões visíveis e operáveis quando o teclado móvel está ativo.
  4. **Conformidade do Modo Híbrido:**
     * Zero `backdrop-filter` em `.card`, listas, gráficos e tooltips.
     * `backdrop-filter` restrito exclusivamente a `BottomNav`, `Sheet` e botões com classe `.glass-cta`.
  5. **Verificação de Build:**
     * `npm run verify` passando com 0 erros (typecheck, lint, vitest e build).
* **Critério de Aceite Verificável:**
  * Relatório de QA atestando conformidade com a matriz de 5 resoluções, sem pendências de contraste ou ergonomia, e build 100% verde.

---

## 5. Resumo das Ondas e Alocação dos Agentes

| Onda | Escopo Principal | Esforço | Agente Sugerido | Arquivos Principais | Critério de Aceite Chave |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **W0** | Tokens Livro-Caixa, Tipografia & Primitivas | **M** | Codex Líder / Codex Dev | `globals.css`, `layout.tsx`, `button.tsx`, `card.tsx`, `field.tsx`, `money.tsx` | Sem vidro em cards; inputs $\ge 48$px; build verde |
| **W1** | Shell, Sidebar Sólida & Bottom Nav Vidro | **G** | Codex Dev | `bottom-nav.tsx`, `sheet.tsx`, `sidebar.tsx`, `page-header.tsx`, `layout.tsx` | BottomNav de vidro em mobile; alvos $\ge 44$px; zero overflow |
| **W2** | Gráficos Tinta Fina & Tooltip Sólido | **P** | Codex Dev / Antigravity | `palette.ts`, `tooltip.tsx`, `monthly-flow.tsx`, `projection-chart.tsx` | Tooltip sólido; sem vidro em gráficos; sem quebra em 360px |
| **W3a** | Núcleo: Painel, Lançamentos, Saldos | **G** | Codex Dev | `painel/*`, `lancamentos/*`, `contas/*`, `contas-a-pagar/*` | Saldo Hero 48/64px; linhas de 56px; zero select minúsculo |
| **W3b** | Planejamento, Metas & Projeções | **G** | Antigravity / Codex Dev | `orcamento/*`, `metas/*`, `projecoes/*`, `dividas/*`, `insights/*` | Simuladores adaptados em cards mobile; barras 6px |
| **W3c** | Ingestão, Auth & Integração | **G** | Codex Dev / Codex Líder | `importar/*`, `configuracoes/*`, `integracao/*`, `login/*`, `page.tsx` | Importação em cards no mobile; classes hardcoded limpas |
| **W4** | QA Visual, Acessibilidade & Multi-Res | **M** | Haiku / Codex Líder | Todas as 17 rotas nas 5 resoluções do projeto | Contraste $\ge 4.5:1$; 5 resoluções aprovadas; `npm run verify` |
