// Gera todos os assets de marca. Uso (na raiz do projeto): node docs/marca/gerar-marca.mjs
// Só usa `sharp` (já no projeto). Sem fontes: wordmark é desenhado em traços (monoline).
import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = dirname(fileURLToPath(import.meta.url));
const W = (f, d) => writeFileSync(join(out, f), d);
const MARFIM = "#F4F1EA", TINTA = "#14130F", PRETO = "#000000", BRANCO = "#FFFFFF";
const HEAD = (vb, extra = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" ${extra}>`;

/* Símbolo oficial (T21a): monograma B = M dentro do C (o M fecha a abertura do C). Caixa 64x64, centro (32,32).
   Regular: C raio 22 traço 6, M traço 4,8. Pequeno (aba 16-32px): C raio 20 traço 8, M traço 6. Bbox regular x 7..51,7 y 7..57. */
const stB = (c, w) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="2"`;
const arcC = (cx, cy, r, deg) => { // C aberto à direita, ±deg
  const a = (deg * Math.PI) / 180, x = cx + r * Math.cos(a), dy = r * Math.sin(a);
  return `M${x.toFixed(2)} ${(cy - dy).toFixed(2)}A${r} ${r} 0 1 0 ${x.toFixed(2)} ${(cy + dy).toFixed(2)}`;
};
const glyphB = (c, small = false) => {
  const M = small ? "M23 42V23L32.5 34L42 23V42" : "M22.5 42V22.5L32.5 34L42.5 22.5V42";
  return `<g ${stB(c, small ? 8 : 6)}><path d="${arcC(32, 32, small ? 20 : 22, small ? 40 : 38)}"/></g><g ${stB(c, small ? 6 : 4.8)}><path d="${M}"/></g>`;
};
const glyph = (c, tf = "") => (tf ? `<g transform="${tf}">${glyphB(c)}</g>` : glyphB(c));
const glyphBold = glyph; // tile: mesma geometria regular
const glyphSmall = (c) => glyphB(c, true);
const MARK_VB = "7 7 45 50";

/* Wordmark "Mutano Contas" em traços (monoline 3.6), sem fonte. Linha de base y=30, altura-x y=12, maiúsculas y=3.
   Bojos redondos r=9 (cy=21). Caixa completa 312x34; "Mutano" sozinho (curto) 154x34. */
const MUTANO = [
  "M4 30V4L15 19L26 4V30", // M
  "M35 12V21A9 9 0 0 0 53 21M53 12V30", // u
  "M65 5V22C65 27 67.5 30 72.5 30M59.5 12H72.5", // t
  "M96 12V30", // a (haste)
  "M105 30V12M105 21A9 9 0 0 1 123 21V30", // n
];
const MUTANO_CIRC = [[87, 21], [141, 21]]; // a, o
const CONTAS = [
  "M191.3 7.5A13.5 13.5 0 1 0 191.3 25.5", // C
  "M225 30V12M225 21A9 9 0 0 1 243 21V30", // n
  "M255 5V22C255 27 257.5 30 262.5 30M249.5 12H262.5", // t
  "M286 12V30", // a (haste)
  "M307.5 15.5C306 13.2 304 12 301 12C297 12 295 14 295 16.5C295 19.3 297.5 20.3 301.5 21.3C305.5 22.3 308 23.3 308 26C308 28.2 305.5 30 301.5 30C298 30 295.7 28.8 294.5 26.5", // s
];
const CONTAS_CIRC = [[277, 21], [207, 21]]; // a, o
const circ = ([x, y]) => `<circle cx="${x}" cy="${y}" r="9"/>`;
const wp = (c, d, circs) =>
  `<g fill="none" stroke="${c}" stroke-width="3.6" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="2">${d.map((p) => `<path d="${p}"/>`).join("")}${circs.map(circ).join("")}</g>`;
const wordPaths = (c) => wp(c, [...MUTANO, ...CONTAS], [...MUTANO_CIRC, ...CONTAS_CIRC]); // "Mutano Contas"
const wordCurto = (c) => wp(c, MUTANO, MUTANO_CIRC); // "Mutano"
const WORD_VB = "0 0 312 34", CURTO_VB = "0 0 154 34";

/* Lockups: símbolo B à esquerda (escala 1; altura 50 ≈ maiúscula do wordmark + folga; centro vertical alinhado; borda esquerda em x=0), folga ≈ 2/3 do símbolo.
   Escala do wordmark 1.5. Caixa 0 -8 W 68. */
const lockupWith = (c, word, tx) =>
  `${glyph(c, "translate(-7 0)")}<g transform="translate(${tx} 7.25) scale(1.5)">${word(c)}</g>`;
const lockup = (c) => lockupWith(c, wordPaths, 72);
const lockupCompacto = (c) => lockupWith(c, wordCurto, 72);
const LOCKUP_VB = "0 -8 542 68", COMPACTO_VB = "0 -8 306 68";

const cores = { "": MARFIM, "-claro": TINTA, "-mono-preto": PRETO, "-mono-branco": BRANCO };
for (const [suf, c] of Object.entries(cores)) {
  W(`logo-mark${suf}.svg`, `${HEAD(MARK_VB, 'role="img" aria-label="Símbolo"')}<title>Símbolo</title>${glyph(c)}</svg>`);
  const N = "Mutano Contas", R = (vb, n = N) => HEAD(vb, `role="img" aria-label="${n}"`);
  W(`wordmark${suf}.svg`, `${R(WORD_VB)}<title>${N}</title>${wordPaths(c)}</svg>`);
  W(`wordmark-curto${suf}.svg`, `${R(CURTO_VB, "Mutano")}<title>Mutano</title>${wordCurto(c)}</svg>`);
  W(`logo-horizontal${suf}.svg`, `${R(LOCKUP_VB)}<title>${N}</title>${lockup(c)}</svg>`);
  W(`logo-compacto${suf}.svg`, `${R(COMPACTO_VB, "Mutano")}<title>Mutano</title>${lockupCompacto(c)}</svg>`);
}

/* Ícones. tile = quadrado preto com cantos (any); full = sem cantos (apple/maskable). */
const tile = (size, { round = true, scale = 1.0 } = {}) => {
  const tf = `translate(${32 - 32 * scale} ${32 - 32 * scale}) scale(${scale})`;
  return `${HEAD("0 0 64 64", `width="${size}" height="${size}"`)}<rect width="64" height="64"${round ? ' rx="14"' : ""} fill="${PRETO}"/>${glyphBold(MARFIM, tf)}</svg>`;
};
const tileSmall = () =>
  `${HEAD("0 0 64 64")}<rect width="64" height="64" rx="14" fill="${PRETO}"/>${glyphSmall(MARFIM)}</svg>`;
W("icon.svg", tileSmall());
const png = (svg, size) => sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png().toBuffer();

const files = {
  "apple-icon.png": [tile(64, { round: false }), 180],
  "icon-192.png": [tile(64), 192],
  "icon-512.png": [tile(64), 512],
  "maskable-512.png": [tile(64, { round: false, scale: 0.95 }), 512], // zona segura: raio máx medido 189,9/512 < 204,8 (40%)
};
for (const [f, [svg, n]] of Object.entries(files)) writeFileSync(join(out, f), await png(svg, n));

/* favicon.ico com PNGs embutidos (16/32/48) */
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((n) => png(n <= 32 ? tileSmall() : tile(64), n)));
const head = Buffer.alloc(6);
head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = 6 + 16 * sizes.length;
const dir = sizes.map((n, i) => {
  const e = Buffer.alloc(16);
  e[0] = n; e[1] = n; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(off, 12); off += pngs[i].length;
  return e;
});
writeFileSync(join(out, "favicon.ico"), Buffer.concat([head, ...dir, ...pngs]));

/* OG 1200x630 e Twitter 1200x600: preto, pauta de livro-caixa (linhas a 7%), lockup à esquerda (Mutano Contas). */
const og = (h) => {
  const lines = [];
  for (let y = 70; y < h; y += 70) lines.push(`<rect x="0" y="${y}" width="1200" height="1" fill="${MARFIM}" fill-opacity="0.07"/>`);
  const k = 1.6, cy = h / 2;
  return `${HEAD(`0 0 1200 ${h}`, `width="1200" height="${h}"`)}<rect width="1200" height="${h}" fill="${PRETO}"/>${lines.join("")}<rect x="112" y="0" width="1" height="${h}" fill="${MARFIM}" fill-opacity="0.14"/>
<g transform="translate(168 ${cy - 26 * k}) scale(${k})">${lockup(MARFIM)}</g></svg>`;
};
writeFileSync(join(out, "og-image.png"), await sharp(Buffer.from(og(630)), { density: 192 }).resize(1200, 630).png().toBuffer());
writeFileSync(join(out, "twitter-image.png"), await sharp(Buffer.from(og(600)), { density: 192 }).resize(1200, 600).png().toBuffer());
console.log("ok");
