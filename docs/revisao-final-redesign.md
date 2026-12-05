# Revisão final do redesign (T14r) — somente leitura

HEAD `6c9584c`; escopo `git diff 236ae06..HEAD -- src` (96 arquivos, quase todos UI). Nada foi editado no app. Comparado com `docs/identidade-visual.md` e `docs/plano-redesign-amoled.md`.
Método: leitura dos diffs/arquivos-chave e varredura por padrões (grep). **Não** rodei o app, build nem testes; telas não foram vistas renderizadas. Itens marcados *(verificar)* precisam de olho no navegador.

## Resumo

- **Segurança: 0 críticos, 0 altos.** 1 médio (sem CSP), 4 baixos, o resto confere.
- **Design: 2 altos, 5 médios, resto baixo.** Estrutura (tokens, sheet, bottom-nav, gráficos) está alinhada; o que destoa é a camada de detalhe (números em mono, centavos < 12px, marca antiga, ícones de "IA", cartão por bloco).

---

## 1. Segurança

### Conferido (sem achado)
| Item | Onde | Resultado |
|---|---|---|
| `dangerouslySetInnerHTML` | `src/app/layout.tsx:48` | Único uso; conteúdo é constante literal (`themeScript`), sem dado de usuário. Seguro. |
| `localStorage` | `layout.tsx:34`, `theme-toggle.tsx:19` | Só a chave `fin-theme` (claro/escuro), em `try/catch`. Sem PII. |
| Autorização das actions | `src/server/actions/*.ts` | Todas as exportadas chamam `requireUserId()` (exceto `auth.ts`, que é login/cadastro/logout, e `ownership-security.test.ts`). Escritas filtram por `userId` (ex.: `transactions.ts:182,238,290`). |
| Novos sheets/modais | `bottom-nav.tsx` (QuickEntry), `sheet.tsx` | Chamam `createTransfer`/`createTransaction` já autenticadas; o modal em si não tem lógica de dados. |
| `autoSyncOpenFinance` | `open-finance.ts` (novo), `painel/auto-sync.tsx` | `requireUserId` + só conexões do próprio usuário (`where userId`); cooldown de 5 min aplicado **no servidor** com `UPDATE … WHERE lastAttemptAt < …` atômico (sem corrida entre abas). Cliente só dispara. |
| Links WhatsApp | `lib/whatsapp.ts`, `bill-item.tsx:314`, `bill-list.tsx:388` | Telefone reduzido a dígitos, mensagem com `encodeURIComponent`, host fixo `wa.me`, `rel="noopener noreferrer"`. Sem injeção de `javascript:`. |
| Segredos no cliente | `configuracoes/integracao/panel.tsx` | `clientSecret` em `type="password"`, `autoComplete="new-password"`; a tela só recebe `credentialSaved` (booleano), não o segredo. Campos limpos após salvar. |
| Dados no estado do cliente | `(app)/layout.tsx` | Contas/categorias passadas ao cliente são só as do próprio usuário e só `id/name/kind/nature/color`. |
| Dependências | — | `next 16.4.5`, `zod 4.6.6` (T12h). Não reexecutei `npm audit`. |

### Achados
| # | Sev. | Achado | Onde | Recomendação |
|---|---|---|---|---|
| S1 | **Média** | **Sem Content-Security-Policy.** Há `X-Frame-Options`, `nosniff`, `Referrer-Policy`, mas nenhuma CSP nem `Permissions-Policy`. Qualquer XSS futuro roda sem freio; o `themeScript` inline exige `nonce` ou hash para entrar numa CSP estrita. | `next.config.ts` `headers()` | Adicionar CSP (começar em `Content-Security-Policy-Report-Only`) com `script-src 'self' 'nonce-…'` ou hash do `themeScript`; `frame-ancestors 'none'`; `Permissions-Policy: camera=(), microphone=(), geolocation=()`. |
| S2 | Baixa | `createTransfer` recebe `userId` **do cliente** (`bottom-nav.tsx:90`, `Sidebar` repassa `userId` como prop). O servidor valida (`transactions.ts:343-346`) e usa o da sessão, então **não é IDOR**, mas é superfície desnecessária e expõe o id interno ao JS do cliente. | `transactions.ts:335-347`, `sidebar.tsx:13,48` | Remover o parâmetro `userId` da action e da prop; usar só `requireUserId()`. |
| S3 | Baixa | `generateBillsForMonth(ref: MonthRef, …)` não valida `ref` com zod (mês/ano arbitrários vão a `getBillRulesStatus` e à inserção). Pode gerar contas em período absurdo ou erro 500 do banco; sem vazamento entre usuários. | `bills.ts:193-200` | `z.object({ year: int 2000–2100, month: int 1–12 })` antes de usar. |
| S4 | Baixa | `GET /api/sessao-invalida` faz `signOut` por GET: um link/imagem de terceiro força logout (CSRF de logout). Impacto só de incômodo. | `api/sessao-invalida/route.ts` | Aceitável como está; opcional exigir cabeçalho `Sec-Fetch-Site: same-origin`. |
| S5 | Baixa | `autoSyncOpenFinance` roda a cada abertura do painel, em série por conexão, sem `checkRateLimit` próprio e com `catch(() => {})` silencioso. Cooldown protege a Pluggy, mas uma conexão com erro refaz chamada a cada 5 min e falha em silêncio; vários conectores podem estourar o tempo da função serverless. | `open-finance.ts` (autoSync), `auto-sync.tsx` | Registrar falha (`lastErrorCode` já existe) e mostrar estado; limitar a N conexões por visita ou `Promise.allSettled`. |
| S6 | Info | Campos de credencial só são esvaziados em caso de sucesso (`panel.tsx:71-74`); em erro o segredo permanece no DOM até recarregar. Mínimo. | `integracao/panel.tsx` | Opcional: limpar também em erro. |
| S7 | Info | `Sheet` usa `history.pushState` e fecha em qualquer `popstate` (`sheet.tsx:59`); navegação real por Voltar com sheet aberto fecha o sheet em vez de navegar (comportamento esperado em mobile). Sem risco de segurança. | `sheet.tsx` | — |

---

## 2. Design — desvios por severidade

Referência de severidade: **Alta** = quebra regra dura da identidade/acessibilidade; **Média** = visível e inconsistente; **Baixa** = acabamento.

### Top 5 (resumo)
1. **Alta — Centavos e "R$" a 0,5em ficam ilegíveis em tamanhos pequenos** (`money.tsx:46,50`): em `md` (16px) = 8px, em `sm` (13px) = 6,5px. Identidade: mínimo 12px (regra 8). Só `hero`/`lg` suportam 0,5em.
2. **Alta — Todo dinheiro em IBM Plex Mono** (`.tnum` e `.mono` em `globals.css:374-382` forçam `--font-mono`; `Money` usa `tnum mono`; 38 usos de `font-mono`). Identidade: números em Hanken com `tnum`; Plex só em extrato/tabela densa. Dá aspecto de terminal ao saldo e fura a hierarquia tipográfica. *(Spec pedia verificar o `tnum` do Hanken; validar e então trocar.)*
3. **Média — Marca antiga ainda no ar** (T15b pendente): quadrado "F" com `text-brand` no `sidebar.tsx:19-21`, `layout.tsx:19,22` e `manifest.ts:10` ainda "Financeiro 2.0", landing com tile `ChartPie` (`page.tsx:56`), ícones `public/icon-*.png` antigos. Reaplicar com `docs/marca/INTEGRACAO.md`.
4. **Média — Ícones de "faísca" (regra 5)**: `Sparkles` em `insights/page.tsx:1` e `orcamento/budget-starters.tsx:45`. Trocar por ícone de linha neutro ou nenhum.
5. **Média — Ainda "cartão por bloco"** (regra 3): 79 `<Card>`; painel com 4+ cartões iguais; não foi criado o `Section` (título + linhas com divisor) previsto na identidade §10.2. Resultado: estrutura herda o visual de "cards uniformes" que a direção queria evitar.

### Por tela / componente
| Tela / arquivo | Sev. | Desvio |
|---|---|---|
| **Global `globals.css`** | Alta | `.tnum`/`.mono` → Plex Mono (item 2 acima). |
| | Baixa | `.glass-cta` + variante `cta` do `Button` (`button.tsx:21`): vidro em botão. Permitido só se usado raramente; spec restringe vidro a barra inferior e sheets. Verificar onde é usada (nenhum uso encontrado no grep de `.tsx`, só definida) → remover se órfã. |
| | Baixa | `.sheet-glass` duplica `.glass` com media query; unificar. |
| **`ui/money.tsx`** | Alta | Centavos/R$ a 0,5em em `sm/md` (item 1). |
| | Média | Inteiro em `font-semibold` (600); spec do herói pede 500 (`hero` tem `font-medium` no wrapper mas o filho `font-semibold` sobrescreve). `break-all` pode quebrar dígitos no meio em larguras estreitas. *(verificar a 360px)* |
| **`ui/button.tsx`** | Baixa | Variante `cta` ver acima; resto alinhado (marfim, `active:scale`, `motion-reduce`). |
| **Painel `painel/page.tsx`** | Média | Botões/links com classes duplicadas e conflitantes (`inline-flex … inline-flex h-10`, linha 226; `min-h-11` + `h-10`), `bg-brand-600`/`text-brand-600` (linhas 226,277,348): hoje mapeiam para `--acento`, então `hover:bg-brand-700` = mesma cor (sem estado hover) e mantêm nomenclatura "brand" que a identidade aboliu. |
| | Média | Hero do saldo existe (`size="hero"`, linha 137), mas o resto da tela segue grade de cartões iguais. |
| **Landing `page.tsx`** | Média | Tile `bg-brand-600` + `ChartPie` como logo (linha 56) = padrão de "app template"; hero `text-4xl/5xl font-semibold` não usa a escala (`--text-display/hero`); botões com classes duplicadas (linhas 90,126), `shadow-sm` e `hover:bg-brand-700` sem efeito. Texto: "Clareza no que entra, no que sai e no que sobra" é aceitável, mas o parágrafo tem tom de marketing — *(avaliar copy com o dono)*. |
| **`sidebar.tsx`** | Média | Logo antigo (item 3). Posição fixa do cabeçalho `lg:fixed … lg:w-[232px]` com `pt-[84px]` no `aside` é frágil. *(verificar 1280/1366)* |
| **`bottom-nav.tsx`** | Baixa | Cumpre o spec (5 itens, glass, safe-area, sheet "Mais"). Vidro aplicado por `style` inline + `.glass` redundante. |
| **`sheet.tsx`** | Baixa | Bom (modal nativo, foco, Esc, drag, `prefers-reduced-motion`). `style={{backdropFilter}}` duplica `.glass`. Há **dois** sistemas de modal: `Sheet` e o `<dialog>` próprio de `split-dialog.tsx:226` (+ `confirm-dialog`) → comportamento de foco/histórico/arrasto inconsistente. |
| **Insights / Orçamento** | Média | `Sparkles` (item 4). |
| **Configurações** (`accounts-panel`, `categories-panel`) | Baixa | `text-xs font-semibold tracking-wide uppercase` em títulos (identidade §3 manda remover caixa-alta em cabeçalhos). Idem `bill-item.tsx:244,273,353`. 10 ocorrências. |
| **Integração `integracao/panel.tsx`** | Baixa | Seções com `rounded-xl border bg shadow-xs` artesanais (linhas 225, 528) em vez de `Section`/`.card`; `shadow-xs` contraria "bordas, não sombras". |
| **Recurring banner** | Baixa | `border-brand-200`, ícone `bg-brand-50 text-brand-600`: hoje tudo vira cinza/marfim, mas o banner mistura um tile de ícone decorativo (padrão "card com ícone"). |
| **Contas a pagar `bill-item.tsx`** | Baixa | Botão desabilitado com `opacity-40` (ok), alvos `min-h-11` presentes. WhatsApp link usa `text-[var(--text-in)]` (cor semântica de "entrou" para ação de enviar: leve abuso da regra 4). |
| **Gráficos** (`charts/*`, `palette.ts`) | — | Alinhado ao plano (tooltip sólido, tinta fina, frame com tabela acessível). Sem achado crítico; não vistos renderizados. |
| **Dark/Claro** | — | Tokens do bloco §2 aplicados (`--acento`, `--on-acento`, `--text-in/out/warn`). `viewport.themeColor` correto. Sem gradientes (`grep gradient` vazio), sem emoji, sem `backdrop-filter` fora de nav/sheet/glass. |

### Regras do "NUNCA fazer" (checagem)
| # | Regra | Status |
|---|---|---|
| 1 | Sem gradiente/glow/neon | ✅ nenhum gradiente; sem sombras coloridas |
| 2 | Sem `backdrop-filter` em cards/listas | ✅ só `.glass`, `.sheet-glass`, `.glass-cta`, nav |
| 3 | Sem cartões todos iguais | ⚠️ 79 `<Card>`; falta `Section` |
| 4 | Cor só com significado | ⚠️ leve abuso (verde no botão WhatsApp) |
| 5 | Sem faísca/estrela/IA | ❌ `Sparkles` ×2 |
| 6 | Sem emoji decorativo | ✅ nenhum encontrado |
| 7 | Dinheiro tnum, sinal `−` | ⚠️ tnum ok, mas em Plex Mono; `−` ok |
| 8 | Alvos ≥44px, texto ≥12px, input ≥16px | ❌ centavos 6,5–8px em `Money sm/md`; alvos `min-h-11` ok |
| 9 | Sem copy de marketing | ⚠️ landing *(avaliar)* |
| 10 | Sem animar layout / respeitar reduced-motion | ✅ `motion-reduce` presente nos novos componentes |

---

## 3. Ordem sugerida de correção
1. `Money`: centavos/R$ ≥ 12px em `sm/md` (ou `0.75em` mínimo) e inteiro em 500 — **alta, 10 min**.
2. `.tnum`/`.mono`: trocar para Hanken `tnum` (validar alinhamento); manter `.mono` só para extrato/tabelas — **alta**.
3. T15b: aplicar marca nova (`docs/marca/INTEGRACAO.md`) — **média**, já documentado.
4. Remover `Sparkles`; limpar classes duplicadas de painel/landing; remover `.glass-cta` se órfã — **média/baixa**.
5. Criar `Section` e reduzir cartões no painel — **média**, trabalho maior.
6. Segurança: CSP em modo report-only (S1), remover `userId` do `createTransfer` (S2), validar `ref` (S3).

Skills usadas: agent-skills:security-and-hardening e impeccable como critério (lidas como checklist, sem rodar o launcher); security-auditor como guia, sem subagente.
