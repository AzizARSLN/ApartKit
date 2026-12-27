import { AppError } from "../../shared/errors/app-error.js";
import { Money, money, moneyToString } from "../../shared/utils/money.js";

/**
 * Tek seferlik yüzde faiz: tutar × oran / 100, kuruşa yuvarlanır.
 * Oran veritabanından "2.0000" gibi 4 ondalıkla gelir; Money yalnızca 2 ondalık kabul eder.
 */
export function calculateLateFee(openAmount: string, ratePercent: string): string {
  const open = money(openAmount);
  const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(ratePercent.trim());
  if (!match) throw new AppError("INVALID_RATE", "Faiz oranı geçersiz.", 400);
  const scaledRate = `${match[1]}${(match[2] ?? "").padEnd(4, "0")}`;
  if (open.isZero() || /^0+$/.test(scaledRate)) return moneyToString(Money.zero());
  return moneyToString(open.mulRatio(money(scaledRate), money("1000000")));
}

export function isPastDue(dueDate: Date, asOf: Date): boolean {
  const due = new Date(dueDate);
  due.setHours(0, 0, 0, 0);
  const ref = new Date(asOf);
  ref.setHours(0, 0, 0, 0);
  return ref.getTime() > due.getTime();
}
