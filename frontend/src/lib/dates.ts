const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

export const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Yerel bugün. toISOString() UTC olduğundan gece yarısından sonra dünü verir. */
export function todayLocal(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function periodLabel(period: string): string {
  const [y, m] = period.split("-");
  const month = MONTHS[Number(m) - 1];
  return month ? `${month} ${y}` : period;
}

export function nextPeriod(period: string): string {
  const [y = 0, m = 1] = period.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
