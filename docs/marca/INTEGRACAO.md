# INTEGRACAO — símbolo oficial B (M dentro do C) no app (para o Codex Dev, T21b)

Contexto: nome "Mutano Contas" / "Mutano" e wordmark novo já estão no app (T19b). Falta trocar o **símbolo** (antigo anel + régua dupla) pelo monograma B (T21a). O wordmark não muda.
Regra: copiar de `docs/marca/`, não editar os assets. Sem dependência nova. Rodar `npm run build` e `npm run lint` ao final. Não mexer em `docs/marca/*.mjs`.

## 1. Arquivos a copiar (exato; todos substituem o existente, mesmo nome)

| Origem (`docs/marca/`) | Destino | Tamanho |
|---|---|---|
| `icon.svg` | `src/app/icon.svg` | tile preto, símbolo versão pequena (aba) |
| `favicon.ico` | `src/app/favicon.ico` | 16/32 pequena, 48 regular |
| `apple-icon.png` | `src/app/apple-icon.png` | 180x180, sem cantos |
| `og-image.png` | `src/app/opengraph-image.png` | 1200x630, lockup novo |
| `twitter-image.png` | `src/app/twitter-image.png` | 1200x600, lockup novo |
| `icon-192.png` | `public/icon-192.png` | PWA any |
| `icon-512.png` | `public/icon-512.png` | PWA any |
| `maskable-512.png` | `public/maskable-512.png` | PWA maskable (zona segura OK) |

Total: 5 em `src/app`, 3 em `public`. `manifest.ts` não muda (nomes e rotas dos ícones são os mesmos).
Não copiar: `gerar-marca.mjs`, `manifest.webmanifest`, `*.md`, `monograma/`, variantes `*-mono-*` e `logo-*.svg`/`wordmark*.svg` (o app usa o componente TSX abaixo).

## 2. `src/components/brand/logo.tsx`

Trocar **só** `LogoMark` (o resto do arquivo, `Wordmark`, `WordmarkCurto`, `Mutano`, fica):
```tsx
export function LogoMark({ className }: { className?: string }) {
  return <svg viewBox="7 7 45 50" className={className} fill="none" stroke="currentColor" strokeMiterlimit={2} aria-hidden="true">
    <path d="M49.34 18.46A22 22 0 1 0 49.34 45.54" strokeWidth={6} />
    <path d="M22.5 42V22.5L32.5 34L42.5 22.5V42" strokeWidth={4.8} />
  </svg>;
}
```
(Sem `fill="currentColor"`: são só traços. Proporção 45:50.)

Ajustar `Logo` para o símbolo ter a **mesma altura do wordmark** (no SVG do lockup eles têm ≈ a mesma altura) e a folga proporcional (≈ 2/3 da largura do símbolo ≈ 12-14px):
```tsx
export function Logo({ className, compacto }: { className?: string; compacto?: boolean }) {
  return <span className={cn("inline-flex shrink-0 items-center gap-3 text-[var(--text)]", className)}>
    <LogoMark className={compacto ? "h-5 w-auto shrink-0" : "h-5 w-auto shrink-0 sm:h-6"} />
    {compacto ? <WordmarkCurto className="h-5 w-auto shrink-0" /> : <Wordmark className="h-5 w-auto shrink-0 sm:h-6" />}
  </span>;
}
```
Se achar o símbolo pequeno demais ao lado do wordmark na sidebar/topo mobile, pode usar `h-6` só no `LogoMark` do compacto (24px). Não passar disso. Cor continua `text-[var(--text)]`; nunca colorir com acento.
Larguras: compacto ≈ 21 + 12 + 90 = 123px; completo `sm:h-6` ≈ 22 + 12 + 220 = 254px (cabe em 360px: 254 < 328 úteis; no mobile `h-5`: ≈ 19 + 12 + 184 = 215px).

## 3. Verificação (QA)
1. `npm run build` verde; `/icon.svg`, `/favicon.ico`, `/apple-icon.png`, `/opengraph-image.png`, `/twitter-image.png`, `/icon-192.png`, `/icon-512.png`, `/maskable-512.png` respondem 200 e mostram o M dentro do C (não o anel com barras).
2. Aba do navegador (16px) mostra o C com miolo claro no escuro e no claro. Maskable passa em maskable.app (zona segura 40%).
3. Sidebar desktop e topo mobile: símbolo B + "Mutano"; login/cadastro/landing: B + "Mutano Contas". Trocar tema: marfim ↔ tinta sem artefato. Sem sobra do anel antigo: `grep -rn "r=\"19\"\|cy=\"32\" r" src` sem resultado.
4. Larguras: 360x640, 390x844, 1280x720, 1366x768, 1440x900, 1920x1080; sem overflow horizontal no topo; foco de teclado visível no link do logo; logo ≥ tamanhos mínimos do guia.
5. og:image e twitter:image mostram "Mutano Contas" com o B.
