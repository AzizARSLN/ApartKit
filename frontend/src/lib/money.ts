/**
 * Türkçe yazılmış tutarı API biçimine çevirir: "1.250,50" → "1250.50".
 * Anlaşılmayan girdi için null döner; asla sessizce 0 yapmaz.
 */
export function parseMoney(input: string): string | null {
  const text = input.replace(/[\s₺]/g, "");
  let plain: string;
  if (/^(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(text)) {
    plain = text.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    plain = text.replace(/\./g, "");
  } else if (/^\d+(\.\d{1,2})?$/.test(text)) {
    plain = text;
  } else {
    return null;
  }
  const [whole = "0", fraction = ""] = plain.split(".");
  return `${whole.replace(/^0+(?=\d)/, "")}.${fraction.padEnd(2, "0")}`;
}

/** API tutarını giriş alanında Türkçe gösterir: "1250.50" → "1.250,50". */
export function toMoneyField(value: string | null | undefined): string {
  const n = Number(value ?? 0);
  return Number.isFinite(n)
    ? n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "";
}

export const MONEY_HINT = "Tutarı 1.250,00 biçiminde yazın.";
