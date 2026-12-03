// Gera 3 opções de monograma MC. Uso (raiz do projeto): node docs/marca/monograma/gerar-monograma.mjs
// Só `sharp`. Glifos em traços (monoline) numa caixa 64x64, tile preto #000 + marfim #F4F1EA.
import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = dirname(fileURLToPath(import.meta.url));
const MARFIM = "#F4F1EA", PRETO = "#000";
const st = (c, w) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="2"`;
const arc = (cx, cy, r, deg) => { // C aberto à direita, ±deg
  const a = (deg * Math.PI) / 180, x = cx + r * Math.cos(a), dy = r * Math.sin(a);
  return `M${x.toFixed(2)} ${(cy - dy).toFixed(2)}A${r} ${r} 0 1 0 ${x.toFixed(2)} ${(cy + dy).toFixed(2)}`;
};

/* Cada opção: (c, small) => grupo SVG. small = traços grossos p/ 16-32px. Tudo centrado em (32,32). */
const opcoes = {
  /* A: M e C encaixados. O C passa por trás do M (halo preto fino separa os dois): o M fica inteiro e legível. */
  a: (c, small) => {
    const w = small ? 7.5 : 5.2, h = w + (small ? 4 : 3.6);
    const M = small ? "M8 46V18L19 33L30 18V46" : "M9 46V18L19.5 33L30 18V46";
    const Cc = small ? arc(46.5, 32, 16.5, 48) : arc(47, 32, 17.5, 50);
    return `<g ${st(c, w)}><path d="${Cc}"/></g>
<g ${st(PRETO, h)}><path d="${M}"/></g><g ${st(c, w)}><path d="${M}"/></g>`;
  },
  /* B: M dentro de um C grosso; a perna direita do M fecha a abertura do C (contraforma: o vazio do C é o M). */
  b: (c, small) => {
    const w = small ? 8 : 6;
    const R = small ? 20 : 22, deg = small ? 40 : 38;
    const mw = small ? 6 : 4.8;
    const M = small ? "M23 42V23L32.5 34L42 23V42" : "M22.5 42V22.5L32.5 34L42.5 22.5V42";
    return `<g ${st(c, w)}><path d="${arc(32, 32, R, deg)}"/></g><g ${st(c, mw)}><path d="${M}"/></g>`;
  },
  /* C: MC lado a lado, moldura arredondada fina (some na versão pequena). */
  c: (c, small) => {
    const w = small ? 6.5 : 4.6;
    const M = small ? "M9 44V20L18 33L27 20V44" : "M11 43V21L20 32L29 21V43";
    const Cc = small ? arc(47.5, 32, 11, 55) : arc(46, 32, 11, 55);
    const frame = small ? "" : `<rect x="5" y="5" width="54" height="54" rx="12" ${st(c, 2.4)}/>`;
    const tf = small ? "" : ' transform="translate(3.8 3.8) scale(0.88)"';
    return `${frame}<g${tf}><g ${st(c, w)}><path d="${M}"/><path d="${Cc}"/></g></g>`;
  },
};

const svg = (inner, { size, round = true, scale = 1 } = {}) => {
  const tf = scale === 1 ? "" : ` transform="translate(${32 - 32 * scale} ${32 - 32 * scale}) scale(${scale})"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"${size ? ` width="${size}" height="${size}"` : ""}><rect width="64" height="64"${round ? ' rx="14"' : ""} fill="${PRETO}"/><g${tf}>${inner}</g></svg>`;
};
const png = (s, n) => sharp(Buffer.from(s), { density: 384 }).resize(n, n).png().toBuffer();
const MASKS = { a: 0.79, b: 0.95, c: 0.73 }; // zona segura maskable: raio 40% (r<=25.6 de 64); medido em PNG

for (const [k, g] of Object.entries(opcoes)) {
  const p = `opcao-${k}`, MASK = MASKS[k];
  writeFileSync(join(out, `${p}-icon.svg`), svg(g(MARFIM, false)));
  writeFileSync(join(out, `${p}-small.svg`), svg(g(MARFIM, true)));
  writeFileSync(join(out, `${p}-maskable.svg`), svg(g(MARFIM, false), { round: false, scale: MASK }));
  writeFileSync(join(out, `${p}-16.png`), await png(svg(g(MARFIM, true)), 16));
  writeFileSync(join(out, `${p}-32.png`), await png(svg(g(MARFIM, true)), 32));
  writeFileSync(join(out, `${p}-180.png`), await png(svg(g(MARFIM, false), { round: false }), 180));
  writeFileSync(join(out, `${p}-512.png`), await png(svg(g(MARFIM, false)), 512));
  writeFileSync(join(out, `${p}-maskable-512.png`), await png(svg(g(MARFIM, false), { round: false, scale: MASK }), 512));
}

/* Folha comparativa: por opção, linha escura e linha clara com 16/32 (ampliados 4x ao lado), 180 e 512 (reduzido a 180). */
const fundo = { escuro: PRETO, claro: "#F5F3EE" };
const ROW = 250, PAD = 24, W = 1180;
let y = 70;
const label = (x, yy, t, c, sz = 16) => `<text x="${x}" y="${yy}" font-family="Arial,sans-serif" font-size="${sz}" fill="${c}">${t}</text>`;
let layer = `<rect width="${W}" height="${y + 3 * ROW * 2 / 2 * 1 + 3 * ROW + 40}" fill="#777"/>`;
const totalH = 70 + 3 * (ROW * 2 + 30) + 20;
layer = `<rect width="${W}" height="${totalH}" fill="#2a2a2a"/>` + label(PAD, 40, "Mutano Contas — monograma MC: 3 opções (16/32 reais e ampliados 4x; 180; 512 reduzido; maskable em círculo)", "#fff", 20);
const jobs = [];
for (const k of Object.keys(opcoes)) {
  const nome = { a: "A — M e C entrelaçados", b: "B — M dentro do C (contraforma)", c: "C — MC lado a lado em tile" }[k];
  layer += label(PAD, y + 20, nome, "#fff", 20);
  y += 30;
  for (const [tema, bg] of Object.entries(fundo)) {
    const fg = tema === "escuro" ? "#aaa" : "#444";
    layer += `<rect x="${PAD}" y="${y}" width="${W - 2 * PAD}" height="${ROW - 10}" rx="10" fill="${bg}"/>` + label(PAD + 12, y + 22, `fundo ${tema}`, fg, 13);
    const cy = y + 40, p = `opcao-${k}`;
    const place = (file, x, yy, n) => jobs.push({ input: join(out, file), left: x, top: yy, n });
    place(`${p}-16.png`, PAD + 20, cy + 70, 16); place(`${p}-32.png`, PAD + 60, cy + 70, 32);
    jobs.push({ input: join(out, `${p}-16.png`), left: PAD + 130, top: cy, n: 64 }); // 16 ampliado 4x
    jobs.push({ input: join(out, `${p}-32.png`), left: PAD + 210, top: cy, n: 128 }); // 32 ampliado 4x
    place(`${p}-180.png`, PAD + 380, cy, 180);
    place(`${p}-512.png`, PAD + 590, cy, 180);
    jobs.push({ input: join(out, `${p}-maskable-512.png`), left: PAD + 800, top: cy, n: 180, circle: true });
    layer += label(PAD + 20, cy + 130, "16 / 32", fg, 12) + label(PAD + 130, cy + 80 + 16, "16 (4x)", fg, 12).replace(`y="${cy + 96}"`, `y="${cy + 84}"`) + label(PAD + 380, cy + 196, "180", fg, 12) + label(PAD + 590, cy + 196, "512→180", fg, 12) + label(PAD + 800, cy + 196, "maskable (círculo)", fg, 12);
    y += ROW;
  }
  y += 20 - 20;
}
const base = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${totalH}">${layer}</svg>`));
const circ = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><circle cx="90" cy="90" r="90" fill="#fff"/></svg>`);
const comp = [];
for (const j of jobs) {
  let img = sharp(j.input).resize(j.n, j.n, { kernel: j.n > 64 || j.n === 32 || j.n === 16 ? "lanczos3" : "nearest" });
  if (j.n === 64 || j.n === 128) img = sharp(j.input).resize(j.n, j.n, { kernel: "nearest" });
  let buf = await img.png().toBuffer();
  if (j.circle) buf = await sharp(buf).composite([{ input: circ, blend: "dest-in" }]).png().toBuffer();
  comp.push({ input: buf, left: j.left, top: j.top });
}
writeFileSync(join(out, "comparativo.png"), await base.composite(comp).png().toBuffer());
console.log("ok");
