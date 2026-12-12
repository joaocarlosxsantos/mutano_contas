const CITIES = new Set([
  "SAO PAULO", "BARUERI", "CURITIBA", "RIO DE JANEIRO", "BELO HORIZONTE", "PORTO ALEGRE", "BRASILIA", "CAMPINAS", "OSASCO", "SANTO ANDRE", "SAO BERNARDO DO CAMPO", "SAO CAETANO DO SUL", "SANTOS", "RECIFE", "SALVADOR", "FORTALEZA", "GOIANIA", "FLORIANOPOLIS", "NITEROI", "GUARULHOS", "JUNDIAI", "MANAUS", "BELEM", "VITORIA", "VILA VELHA", "CAMPO GRANDE", "CUIABA", "NATAL", "JOAO PESSOA", "MACEIO", "ARACAJU", "TERESINA", "SAO LUIS", "RIBEIRAO PRETO", "SOROCABA", "JOINVILLE", "LONDRINA", "UBERLANDIA", "CONTAGEM", "DUQUE DE CAXIAS", "NOVA IGUACU", "MAUA", "DIADEMA", "COTIA", "TABOAO DA SERRA", "SANTO AMARO",
]);
const STATES = /\b(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b$/;

export type NormalizedDescription = {
  key: string;
  merchantKey: string;
  legacyKey: string;
  providerDescription: string;
  rail: "PIX_SENT" | "PIX_RECEIVED" | "PIX_TRANSFER" | "TED" | "DOC" | "CARD_PURCHASE" | "DIRECT_DEBIT" | "BOLETO" | "OTHER";
};

function fold(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

function removeSensitiveTokens(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, " ")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, " ")
    .replace(/\b(?:CPF|CNPJ|CHAVE\s+PIX|CONTA|AGENCIA|AG|TELEFONE|FONE)\s*[:#-]?\s*[A-Z0-9._/@-]{3,}/gi, " ")
    .replace(/\b[A-Z0-9._%+-]+\s*@\s*[A-Z0-9.-]+\b/gi, " ")
    .replace(/\b\+?\d[\d ()-]{8,}\d\b/g, " ")
    .replace(/\b[0-9A-F]{8}-[0-9A-F-]{27,}\b/gi, " ")
    .replace(/\b(?:CPF|CNPJ|CHAVE\s+PIX|CONTA|AGENCIA|AG)\b/gi, " ")
    .replace(/\bPIX\s*$/i, " ");
}

function stripNoise(value: string): string {
  return value
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{2}[/-]\d{2}(?:[/-]\d{2,4})?\b/g, " ")
    .replace(/\b(?:PARC(?:ELA)?\s*)?\(?\d{1,2}\s*\/\s*\d{1,2}\)?\b/g, " ")
    .replace(/\bPARC(?:ELA)?\b/g, " ")
    .replace(/\b(?:AUT|AUTORIZACAO|LOJA|FILIAL|TERM(?:INAL)?)\s*#?\s*\d{1,6}\b/g, " ")
    .replace(/\b\d{2}:\d{2}(?::\d{2})?\b/g, " ")
    .replace(/\b\d{6,}\b/g, " ");
}

function canonicalizePrefix(value: string): { text: string; rail: NormalizedDescription["rail"] } {
  let text = value;
  let rail: NormalizedDescription["rail"] = "OTHER";
  if (/^PIX\s+(?:TRANSF|TRANSFERENCIA)\b/.test(text)) rail = "PIX_TRANSFER";
  else if (/^PIX\s+(?:ENVIAD[AO]|SAIDA)\b/.test(text)) rail = "PIX_SENT";
  else if (/^PIX\s+(?:RECEBID[AO]|ENTRADA)\b/.test(text)) rail = "PIX_RECEIVED";
  else if (/^TED\b/.test(text)) rail = "TED";
  else if (/^DOC\b/.test(text)) rail = "DOC";
  else if (/^COMPRA\s+(?:NO\s+)?CART(?:A|Ãƒ)O\b|^COMPRA\s+(?:VISA|MASTERCARD|ELO|ELECTRON)\b/.test(text)) rail = "CARD_PURCHASE";
  else if (/^(?:DEB(?:ITO)?\s+AUT|SISDEB)\b/.test(text)) rail = "DIRECT_DEBIT";
  else if (/^(?:PAG(?:AMENTO)?\s+BOLETO|BOLETO)\b/.test(text)) rail = "BOLETO";

  const channelPrefixes: Array<[RegExp, string]> = [
    [/^COMPRA\s+(?:NO\s+)?CART(?:A|Ãƒ)O\s+(?:\d{2}[/-]\d{2}(?:[/-]\d{2,4})?\s+)?/, "COMPRA CARTAO "],
    [/^COMPRA\s+(?:VISA|MASTERCARD|ELO|ELECTRON)\s+/, "COMPRA CARTAO "],
    [/^DEB(?:ITO)?\s+AUT(?:OMATICO)?\s+/, "DEBITO AUTOMATICO "], [/^SISDEB\s+/, "DEBITO AUTOMATICO "],
    [/^PAG(?:AMENTO)?\s+BOLETO\s+/, "BOLETO "],
    [/^TED\s+(?:RECEBIDA|RECEBIDO|ENVIADA|ENVIADO)?\s*\d{2,3}\s*\/\s*\d+\s+/, "TED "],
    [/^TED\s+(?:RECEBIDA|RECEBIDO|ENVIADA|ENVIADO)\s+/, "TED "], [/^DOC\s+\d+\s+/, "DOC "],
  ];
  for (let pass = 0; pass < 3; pass++) {
    const before = text;
    for (const [pattern, replacement] of channelPrefixes) text = text.replace(pattern, replacement);
    const acquirers: Array<[RegExp, string]> = [
      [/^IFD\s*\*\s*/, ""], [/^IFOOD\s*\*\s*/, ""],
      [/^(?:MP|MERCADOPAGO|MERCADO\s+PAGO)\s*\*\s*/, ""],
      [/^(?:PAG|PAGSEGURO|PAGBANK)\s*\*\s*/, ""],
      [/^(?:UBER\s*\*\s*)EATS\s*/, "UBER EATS "], [/^UBER\s*\*\s*TRIP\s*/, "UBER "],
      [/^(?:STN|STONE)\s*\*\s*/, ""], [/^(?:CIE|CIELO)\s*\*\s*/, ""],
      [/^(?:GETNET|REDECARD|REDE|SUMUP|PAYPAL|PICPAY|ASAAS|PJBANK)\s*\*?\s*/, ""],
      [/^99\s*\*\s*(?:APP|POP|TAXI)\s*/, "99 "],
    ];
    for (const [pattern, replacement] of acquirers) {
      if (pattern.test(text)) { text = text.replace(pattern, replacement); break; }
    }
    if (before === text) break;
  }
  return { text, rail };
}

function cleanMerchant(value: string): string {
  let tokens = value.split(" ").filter((token) => token && (!/^\d+$/.test(token) || token === "99") && !/^(?:HELP|COM|WWW|TRIP|SUPORTE|APP)$/.test(token));
  tokens = tokens.filter((token, index) => token !== tokens[index - 1] || token === "99");
  while (tokens.length && /^(?:LTDA|ME|EPP|EIRELI|SA|S|COMERCIO|SERVICOS|SERVICO|BR|BRA)$/.test(tokens.at(-1)!)) {
    tokens.pop();
    if (tokens.at(-1) === "A" && tokens.at(-2) === "S") tokens.splice(-2);
  }
  let result = tokens.join(" ").trim();
  result = result.replace(/\s+(?:S\s+A|S\s*\.\s*A\.?)$/i, "").trim();
  while (STATES.test(result)) result = result.replace(STATES, "").trim();
  for (const city of [...CITIES].sort((a, b) => b.length - a.length)) {
    if (result === city || result.endsWith(` ${city}`)) { result = result.slice(0, -city.length).trim(); break; }
  }
  return result.replace(/\s+/g, " ").trim();
}

function stripLeadingAcquirer(value: string): string {
  const acquirers: Array<[RegExp, string]> = [
    [/^IFD\s*\*\s*/, ""], [/^IFOOD\s*\*\s*/, ""],
    [/^(?:MP|MERCADOPAGO|MERCADO\s+PAGO)\s*\*\s*/, ""],
    [/^(?:PAG|PAGSEGURO|PAGBANK)\s*\*\s*/, ""],
    [/^(?:UBER\s*\*\s*)EATS\s*/, "UBER EATS "], [/^UBER\s*\*\s*TRIP\s*/, "UBER "],
    [/^(?:STN|STONE)\s*\*\s*/, ""], [/^(?:CIE|CIELO)\s*\*\s*/, ""],
    [/^(?:GETNET|REDECARD|REDE|SUMUP|PAYPAL|PICPAY|ASAAS|PJBANK)\s*\*?\s*/, ""],
    [/^99\s*\*\s*(?:APP|POP|TAXI)\s*/, "99 "],
  ];
  let result = value;
  for (let pass = 0; pass < 3; pass++) {
    const before = result;
    for (const [pattern, replacement] of acquirers) if (pattern.test(result)) { result = result.replace(pattern, replacement); break; }
    if (before === result) break;
  }
  return result;
}

export function normalizeDescription(description: string): NormalizedDescription {
  const safeInput = removeSensitiveTokens(description);
  const raw = fold(stripNoise(safeInput)).replace(/[|]+/g, " ").replace(/[^A-Z0-9*]+/g, " ").replace(/\s+/g, " ").trim();
  const prefix = canonicalizePrefix(raw);
  const channel = prefix.text.match(/^(PIX ENVIADO|PIX RECEBIDO|PIX TRANSFERENCIA|TED|DOC|COMPRA CARTAO|DEBITO AUTOMATICO|BOLETO)\b/);
  const legacyChannel = channel?.[1] ?? "";
  const rest = stripLeadingAcquirer(prefix.text.slice(legacyChannel.length).trimStart()).replace(/\*/g, " ").replace(/[^A-Z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  const merchantKey = cleanMerchant(rest);
  const key = merchantKey;
  const legacyKey = [legacyChannel, merchantKey].filter(Boolean).join(" ");
  const providerRail = prefix.rail === "PIX_SENT" ? "PIX ENVIADO" : prefix.rail === "PIX_RECEIVED" ? "PIX RECEBIDO" : prefix.rail === "PIX_TRANSFER" ? "PIX TRANSFERENCIA" : prefix.rail === "CARD_PURCHASE" ? "COMPRA CARTAO" : prefix.rail === "DIRECT_DEBIT" ? "DEBITO AUTOMATICO" : prefix.rail === "BOLETO" ? "BOLETO" : prefix.rail === "OTHER" ? "" : prefix.rail;
  const providerDescription = [providerRail, merchantKey].filter(Boolean).join(" ").replace(/\b\d+\b/g, " ").replace(/\s+/g, " ").trim();
  return { key, merchantKey, legacyKey, providerDescription, rail: prefix.rail };
}
