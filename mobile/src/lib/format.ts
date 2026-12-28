const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

/** "2500.5" → "2.500,50 TL". Eksi işareti korunur. */
export function money(value: string | number): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const [whole, cents] = Math.abs(n).toFixed(2).split(".");
  return `${n < 0 ? "-" : ""}${whole.replace(/\B(?=(\d{3})+$)/g, ".")},${cents} TL`;
}

export function period(value: string | null): string {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  return match ? `${MONTHS[Number(match[2]) - 1]} ${match[1]}` : (value ?? "");
}

/** Gün bilgisi ("2026-12-10") saat dilimiyle kaymadan, zaman bilgisi telefonun saatine göre yazılır. */
export function date(value: string | null): string {
  if (!value) return "";
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const [y, m, d] = day
    ? [Number(day[1]), Number(day[2]) - 1, Number(day[3])]
    : [new Date(value).getFullYear(), new Date(value).getMonth(), new Date(value).getDate()];
  return `${d} ${MONTHS[m]} ${y}`;
}

export function iban(value: string): string {
  return value.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");
}

export const TICKET_STATUS: Record<string, { label: string; tone: "wait" | "ok" | "quiet" }> = {
  OPEN: { label: "Alındı", tone: "wait" },
  IN_PROGRESS: { label: "İlgileniliyor", tone: "wait" },
  RESOLVED: { label: "Çözüldü", tone: "ok" },
  CLOSED: { label: "Kapandı", tone: "quiet" },
};

export const TICKET_CATEGORY: Record<string, string> = {
  FAULT: "Arıza",
  CLEANING: "Temizlik",
  SECURITY: "Güvenlik",
  PARKING: "Otopark",
  NOISE: "Gürültü",
  FINANCE: "Aidat ve ödeme",
  GENERAL: "Diğer",
};

export const PAYMENT_METHOD: Record<string, string> = {
  CASH: "Nakit",
  BANK: "Banka",
  BANK_TRANSFER: "Banka",
  CARD: "Kart",
  CREDIT_CARD: "Kart",
};
