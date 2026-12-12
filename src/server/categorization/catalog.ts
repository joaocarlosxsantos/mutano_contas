import type { CategoryKind } from "@/db/schema";

export type CatalogMatch = { categoryName: string; kind: CategoryKind };

const MERCHANTS: Array<{ terms: string[]; categoryName: string; kind: CategoryKind }> = [
  { terms: ["IFOOD", "RAPPI", "UBER EATS", "ZE DELIVERY", "MCDONALDS", "BURGER KING", "SUBWAY", "OUTBACK", "STARBUCKS", "HABIBS", "GIRAFFAS", "SPOLETO", "COCO BAMBU", "MADERO", "PIZZARIA", "RESTAURANTE", "BK"], categoryName: "Alimentação fora", kind: "EXPENSE" },
  { terms: ["NETFLIX", "SPOTIFY", "DISNEY PLUS", "DISNEY", "HBO", "MAX", "AMAZON PRIME", "ICLOUD", "GOOGLE ONE", "YOUTUBE PREMIUM", "GLOBOPLAY", "TELECINE", "PARAMOUNT", "DEEZER", "ADOBE", "MICROSOFT 365", "GOOGLE WORKSPACE", "CANVA", "DROPBOX"], categoryName: "Assinaturas", kind: "EXPENSE" },
  { terms: ["CARREFOUR", "PAO DE ACUCAR", "ASSAI", "ATACADAO", "HORTIFRUTI", "SUPERMERCADO", "MERCADO EXTRA", "GPA", "MATEUS", "BH SUPERMERCADOS", "SAMS CLUB", "OBOM", "TENDA ATACADO", "FORT ATACADISTA", "ANGELONI", "ZONA SUL", "SACOLAO", "DIA BRASIL", "SAVEGNAGO"], categoryName: "Mercado", kind: "EXPENSE" },
  { terms: ["DROGARIA SAO PAULO", "DROGASIL", "DROGA RAIA", "PAGUE MENOS", "PANVEL", "PACHECO", "FARMACIA", "DROGARIA", "ULTRAFARMA", "NISSEI", "DROGARIA ARAUJO", "DROGARIA VENANCIO", "ONOFRE"], categoryName: "Saúde", kind: "EXPENSE" },
  { terms: ["UBER", "99 POP", "99 APP", "99 TAXI", "SHELL", "IPIRANGA", "PETROBRAS", "POSTO", "CONECTCAR", "SEM PARAR", "VELOE", "TAGGY", "TAXI", "ONIBUS", "METRO", "AZUL", "GOL LINHAS", "LATAM", "TAP AIR", "BUSER", "BLA BLA CAR"], categoryName: "Transporte", kind: "EXPENSE" },
  { terms: ["SMART FIT", "SMARTFIT", "BLUEFIT", "TOTALPASS", "GYMPASS", "BARBEARIA", "SALAO", "ESMALTERIA"], categoryName: "Cuidados pessoais", kind: "EXPENSE" },
  { terms: ["MERCADO LIVRE", "SHOPEE", "AMAZON", "MAGALU", "AMERICANAS", "RENNER", "ZARA", "SHEIN", "ALIEXPRESS", "TEMU", "MOBLY", "CASAS BAHIA", "PONTO FRIO", "FAST SHOP", "DECATHLON", "CENTAURO", "PETZ", "COBASI", "PETLOVE", "KABUM"], categoryName: "Compras", kind: "EXPENSE" },
  { terms: ["CINEMARK", "CINEMA", "INGRESSO", "STEAM", "PLAYSTATION", "XBOX", "AIRBNB", "HOTEL", "HOTEIS.COM", "BOOKING.COM", "CVC", "HOTEL URBANO", "TICKETMASTER"], categoryName: "Lazer", kind: "EXPENSE" },
  { terms: ["ENEL", "CEMIG", "COPEL", "SABESP", "VIVO", "CLARO", "TIM", "OI", "ENERGIA", "LIGHT SERVICOS", "CPFL", "EQUATORIAL", "SANEAGO", "COPASA", "CELESC", "EDP ENERGIA", "COMGAS", "ULTRAGAZ", "NATURGY", "BRK AMBIENTAL", "CORSAN", "SANEPAR", "CAERN", "COMPESA", "EMBASA", "TIM LIVE", "CLARO NET", "VIVO FIBRA", "ALGAR TELECOM"], categoryName: "Contas de casa", kind: "EXPENSE" },
  { terms: ["ALUGUEL", "CONDOMINIO", "IPTU", "FINANCIAMENTO IMOVEL", "QUINTOANDAR", "LOFT"], categoryName: "Moradia", kind: "EXPENSE" },
  { terms: ["ESCOLA", "FACULDADE", "UDEMY", "ALURA", "CURSO", "SENAC", "FAM", "FIES", "KROTON", "UNIP", "ESTACIO", "DESCOMPLICA"], categoryName: "Educação", kind: "EXPENSE" },
];

const MCC: Record<string, CatalogMatch> = {};
function add(codes: string, categoryName: string) { for (const code of codes.split(" ")) MCC[code] = { categoryName, kind: "EXPENSE" }; }
add("5411 5422 5441 5451 5462 5499", "Mercado");
add("5811 5812 5813 5814", "Alimentação fora");
add("5921 5977 8011 8021 8031 8041 8042 8043 8049 8062 8071 8099", "Saúde");
add("5995 5999 5942 5943 5944 5945 5946 5947 5948 5949 5651 5661 5691 5732 5734 5735 5941 5311 5331 5399 5611 5621 5631 5641 5671 5681 5699", "Compras");
add("7011 7032 7033 7832 7911 7922 7991 7996 7997 7999", "Lazer");
add("4511 4111 4112 4131 4784 4789 7523", "Transporte");
add("4900 4812 4814 4816 4899", "Contas de casa");
add("6300 5960 5968 5969", "Assinaturas");
add("8211 8220 8241 8244 8249 8299", "Educação");
add("5211 5231 5251 5261", "Moradia");
add("7372 7399 6513 6514", "Assinaturas");

function hasTerm(description: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?:^|\\b)${escaped}(?:$|\\b)`).test(description);
}

export function matchMerchant(normalizedDescription: string): CatalogMatch | null {
  const description = normalizedDescription.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const match = MERCHANTS.flatMap((item) => item.terms.map((term) => ({ ...item, term })))
    .filter((item) => hasTerm(description, item.term))
    .sort((a, b) => b.term.length - a.term.length)[0];
  return match ? { categoryName: match.categoryName, kind: match.kind } : null;
}

export function matchMcc(payeeMcc: number | string | null | undefined): CatalogMatch | null {
  if (payeeMcc == null) return null;
  return MCC[String(payeeMcc)] ?? null;
}
