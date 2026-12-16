# Auditoria de Modais, Sheets e Menus (Mobile e Desktop)

Auditoria de acessibilidade, responsividade (`360x640`, `390x844` e desktop), empilhamento (`z-index`) e contraste (temas claro e escuro) para os componentes modais, drawers, popovers e menus da aplicação.

## 1. Inventário de Componentes

| Componente | Arquivo | Tipo | Gatilho |
| :--- | :--- | :--- | :--- |
| `Sheet` | `src/components/sheet.tsx` | Modal / Bottom-sheet (`<dialog>`) | Base compartilhada |
| `ConfirmProvider` / `Dialog` | `src/components/ui/confirm-dialog.tsx` | AlertDialog (`<Sheet role="alertdialog">`) | `useConfirm()` |
| `NotificationBell` / `NotificationsFeed` | `src/components/notification-center.tsx` | Sheet | Botão sino (mobile/desktop) |
| `BottomNav` ("Mais") | `src/components/bottom-nav.tsx` | Sheet | Botão "Mais" na barra mobile |
| `QuickEntry` | `src/components/bottom-nav.tsx` | Sheet | Botão "+" / "Novo lançamento" |
| `SectionTour` | `src/components/onboarding/section-tour.tsx` | Sheet | Botão "Começar tour" / evento |
| `SiteChat` | `src/components/site-chat.tsx` | Painel flutuante (`role="dialog" aria-modal="false"`) | Botão launcher flutuante |
| `ExportMenu` | `src/app/(app)/lancamentos/export-menu.tsx` | Dropdown menu (`role="menu"`) | Botão "Exportar" |
| `PeriodSwitcher` | `src/app/(app)/lancamentos/period-switcher.tsx` | Popover (`role="dialog"`) | Botão "Período customizado" |
| `TransferDialog` | `src/app/(app)/lancamentos/transfer-dialog.tsx` | Sheet | Botão "Nova transferência" |
| `SplitDialog` | `src/app/(app)/lancamentos/split-dialog.tsx` | Sheet (`maxWidth="xl"`) | Botão "Dividir" no lançamento |
| `TransactionList` (detalhes) | `src/app/(app)/lancamentos/transaction-list.tsx` | Sheet | Clique na linha do lançamento |
| `NewAccountSheet` | `src/app/(app)/contas/new-account.tsx` | Sheet | Botão "Criar conta" |
| `BackupButton` | `src/app/(app)/configuracoes/backup-button.tsx` | Sheet (`maxWidth="md"`) | Botão "Baixar backup (JSON)" |
| `DebtExpenseModal` | `src/app/(app)/dividas/debt-expense-modal.tsx` | Sheet | Botão "Adicionar lançamento" |
| `ImportPluggyLoans` | `src/app/(app)/dividas/import-pluggy-loans.tsx` | Sheet (`maxWidth="xl"`) | Botão "Importar da Pluggy" |
| `CreateSharedGroup` / `AddSharedExpense` / `RecordSettlement` | `src/app/(app)/contas-a-pagar/grupos/group-forms.tsx` | Sheet | Botões de grupo/despesa/acerto |

*(Nota: os sheets da seção Conexões em `src/app/(app)/configuracoes/integracao/panel.tsx` utilizam o componente compartilhado `Sheet` e não foram alterados diretamente neste escopo.)*

---

## 2. Achados Corrigidos (Severidade Alta e Média)

### Alta
1. **`SiteChat` estoura o topo da viewport em `360x640` e fica atrás do header mobile** (`src/components/site-chat.module.css:1-15, 57-59`)
   - **Causa:** `.panel` calculava `height: min(38rem, calc(var(--site-chat-viewport-height, 100dvh) - 2.5rem - env(safe-area-inset-top)))` sem descontar `--site-chat-bottom` (`~6rem`) e a altura do launcher + gap (`4.75rem`), ultrapassando o topo em telas baixas (`640px`). Além disso, `.anchor` tinha `z-index: 35`, abaixo do header mobile (`z-40`) e do `PwaInstallBanner` (`z-40`).
   - **Correção:** Subtraído `var(--site-chat-bottom)` e `4.75rem` da altura máxima de `.panel` (mobile e desktop) e ajustado `.anchor` para `z-index: 45`.

2. **`ExportMenu` e `PeriodSwitcher` podiam estourar horizontalmente em `360x640`** (`src/app/(app)/lancamentos/export-menu.tsx`, `src/app/(app)/lancamentos/period-switcher.tsx`)
   - **Causa:** Ambos usavam `right-0` fixo com `w-64` (`256px`) e `w-72` (`288px`). Quando o botão quebrava de linha ou ficava à esquerda em `360px`, o menu/popover vazava para fora da borda esquerda.
   - **Correção:** Adicionada detecção de espaço disponível (`alignLeft` dinâmico ao abrir) e `max-w-[calc(100vw-2rem)]`, além de `z-30`.

### Média
3. **`Sheet` com múltiplos diálogos empilhados fechava todos no `Esc`, falhava focus trap em campos ocultos e restaurava scroll cedo** (`src/components/sheet.tsx`)
   - **Causa:** `onKeyDown` no `document` não verificava se o `dialog` era o do topo (`dialog[open]` mais recente); `FOCUSABLE_SELECTOR` incluía inputs dentro de containers `hidden` (ex.: `QuickEntryForm`); `Shift+Tab` com foco no `<dialog>` não redirecionava para dentro do painel; e `document.body.style.overflow` era restaurado mesmo com outro `<dialog open>` ainda aberto.
   - **Correção:** Adicionados `isTopmostDialog(dialog)`, `getVisibleFocusable(panel)`, tratamento de foco inicial fora do painel no `Tab`/`Shift+Tab` e restauração de `overflow` apenas quando não restam `dialog[open]`.

4. **Contraste reduzido em `Sheet` com `.glass` sobre fundos escuros** (`src/components/sheet.tsx`)
   - **Causa:** A classe `.glass` (`76%` de opacidade fora de `@layer`) sobrescrevia `bg-[var(--surface)]`, reduzindo contraste de `--text-subtle` e `--text-muted` sobre o backdrop escurecido.
   - **Correção:** Removida `.glass` do painel do `Sheet`, mantendo `bg-[var(--surface)]` sólido com `shadow-[var(--shadow-overlay)]`.

5. **`ExportMenu` e `PeriodSwitcher` não fechavam por `Esc` e faltavam atributos ARIA** (`src/app/(app)/lancamentos/export-menu.tsx`, `src/app/(app)/lancamentos/period-switcher.tsx`)
   - **Correção:** Adicionado listener de `Escape` devolvendo foco ao botão gatilho, além de `aria-haspopup`, `aria-expanded`, `aria-controls`, `role="menu"`/`role="menuitem"` (`ExportMenu`) e `role="dialog"`/`aria-label` (`PeriodSwitcher`).

6. **Anel de foco branco no tema escuro em `ConfirmDialog`** (`src/components/ui/confirm-dialog.tsx:142, 150`)
   - **Correção:** Adicionado `focus-visible:ring-offset-[var(--surface)]` nos botões de cancelar e confirmar.

7. **Cor de erro indefinida em `BackupButton`** (`src/app/(app)/configuracoes/backup-button.tsx:112`)
   - **Causa:** Uso de `text-[var(--coral,red)]` (`--coral` inexistente, caindo em `red` puro sem contraste adequado no tema escuro).
   - **Correção:** Substituído por `text-[var(--text-out)]`.

8. **Atributos ARIA ausentes em gatilhos e seletores**
   - `NotificationBell` (`src/components/notification-center.tsx:88`): adicionados `aria-haspopup="dialog"` e `aria-expanded={open}`.
   - `SplitDialog` (`src/app/(app)/lancamentos/split-dialog.tsx:201`): adicionado `aria-pressed={mode === m.key}` nos botões de modo.
   - `TransactionList` (`src/app/(app)/lancamentos/transaction-list.tsx:368`): adicionado `aria-haspopup="dialog"` no botão que abre os detalhes do lançamento.

---

## 3. Achados de Severidade Baixa (Registrados)

1. **`Sheet` — clique e arraste do painel para o backdrop** (`src/components/sheet.tsx:241-246`): Se o usuário pressionar o mouse dentro do painel e soltar no backdrop, `onClick` pode disparar fechamento acidental.
2. **`ConfirmProvider` — chamadas concorrentes** (`src/components/ui/confirm-dialog.tsx:42-46`): Chamar `useConfirm()` enquanto outro `ConfirmDialog` já está aberto sobrescreve `state` sem resolver a `Promise` anterior.
3. **`SiteChat` — não fecha ao clicar fora** (`src/components/site-chat.tsx:191-193`): Por ser widget não-modal (`aria-modal="false"`), fecha apenas por `Esc` (quando o foco está no painel) ou botão fechar.
4. **`TransferDialog` — padding duplo no formulário** (`src/app/(app)/lancamentos/transfer-dialog.tsx:98`): `<form className="space-y-3.5 p-4">` soma `p-4` ao `px-5 py-3` já fornecido pelo `Sheet`.
5. **`BottomNav` — `aria-expanded` no botão "+ Lançar"** (`src/components/bottom-nav.tsx:50`): Possui `aria-haspopup="dialog"`, mas o estado `newOpen` reside em `Sidebar`, omitindo `aria-expanded`.
6. **`SplitDialog` — `<label>` sem `htmlFor`** (`src/app/(app)/lancamentos/split-dialog.tsx:256, 268, 283, 302`): Os inputs possuem `aria-label` acessível, mas os `<label>` visuais não estão vinculados via `htmlFor`/`id`.

---

## 4. Padronização de Rótulo (Extrato vs Lançamentos)

- **Alterado:** `src/app/page.tsx` e `src/lib/i18n/dictionaries/landing-auth.ts` (`"Extrato e fatura importados"` → `"Lançamentos e fatura importados"` em PT-BR e `"Import transactions and card bills"` em EN).
- **Mantido (termos técnicos):** Ocorrências de `"extrato"` em `docs/ajuda/catalogo.md`, `docs/ajuda/guias.md`, `src/app/(app)/importar/*`, `src/lib/i18n/dictionaries/activity.ts` e `src/server/ai/knowledge/retrieve.test.ts` referem-se especificamente ao **extrato bancário** (arquivo CSV/OFX exportado do banco para importação) e não ao módulo/menu `/lancamentos` (que já utiliza "Lançamentos" / "Transactions").
