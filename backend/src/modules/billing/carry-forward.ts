import { eq, sql } from "drizzle-orm";
import type { DbTransaction } from "../../db/client.js";
import { charges } from "../../db/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";
import { Money, money, moneyToString, signedMoney } from "../../shared/utils/money.js";
import { nextChargeStatus } from "../payments/allocation.js";

/**
 * Bir tahakkukun gerçekten tahsil edilen tutarı: yalnızca iptal edilmemiş ödemeler.
 * `c` takma adlı charge satırına LATERAL bağlanır.
 */
export const POSTED_PAID_JOIN = `
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(pa.amount), 0) AS paid
    FROM payment_allocation pa
    JOIN payment p ON p.id = pa.payment_id
    WHERE pa.charge_id = c.id AND p.status = 'POSTED'
  ) al ON true
`;

/**
 * Sonraki döneme devredilen tutar = tutar − açık − tahsil edilen.
 * Ödeme dağıtımı olmayan eski "PAID" kayıtlar devir değil, ödenmiş sayılır.
 * Alacak (eksi) kayıtların devri de eksidir.
 */
export const CARRIED_AMOUNT = `
  CASE
    WHEN c.status = 'PAID' AND al.paid = 0 THEN 0
    WHEN c.amount < 0 THEN LEAST(c.amount - c.open_amount - al.paid, 0)
    ELSE GREATEST(c.amount - c.open_amount - al.paid, 0)
  END
`;

export type RestorableCharge = { id: number; amount: string; openAmount: string; carried: string };
export type RestoreLine = { chargeId: number; openAmount: string; status: "OPEN" | "PARTIAL" | "PAID" };

/** İptal edilen devir tutarını, kaynağındaki tahakkuklara geri dağıtır. */
export function planCarryRestore(
  source: RestorableCharge[],
  amount: string,
): { lines: RestoreLine[]; unrestored: string } {
  let remaining = signedMoney(amount);
  const lines: RestoreLine[] = [];
  // Devir net tutardır: önce alacaklar geri açılır, borçlar kalanla karşılanır.
  for (const charge of source) {
    const carried = signedMoney(charge.carried);
    if (!carried.isNegative()) continue;
    lines.push({
      chargeId: charge.id,
      openAmount: moneyToString(signedMoney(charge.openAmount).plus(carried)),
      status: "OPEN",
    });
    remaining = remaining.minus(carried);
  }
  for (const charge of source) {
    if (remaining.lte(Money.zero())) break;
    const carried = signedMoney(charge.carried);
    if (carried.lte(Money.zero())) continue;
    const apply = Money.min(remaining, carried);
    const nextOpen = money(charge.openAmount).plus(apply);
    lines.push({
      chargeId: charge.id,
      openAmount: moneyToString(nextOpen),
      status: nextChargeStatus(money(charge.amount), nextOpen),
    });
    remaining = remaining.minus(apply);
  }
  return { lines, unrestored: moneyToString(remaining) };
}

/** Toplu tahakkuk açıklamasındaki "← YYYY-AA" devir kaynağı. */
export function carrySourceOf(description: string | null | undefined): string | null {
  return /←\s*(\d{4}-\d{2})/.exec(description ?? "")?.[1] ?? null;
}

/** Aynı sitenin dönem işlemlerini sıraya sokar (çift tıklama, iki kullanıcı). */
export async function lockSiteBilling(tx: DbTransaction, siteId: number): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('billing-period'), ${siteId}::int)`);
}

type Scope = { tenantId: number; siteId: number; period: string; unitId?: number };

export type PeriodChargeState = {
  id: number;
  unitId: number;
  typeCode: string;
  amount: string;
  openAmount: string;
  paid: string;
  carried: string;
  batchDescription: string | null;
};

export async function loadPeriodCharges(tx: DbTransaction, scope: Scope): Promise<PeriodChargeState[]> {
  const result = await tx.execute<{
    id: string;
    unit_id: string;
    type_code: string;
    amount: string;
    open_amount: string;
    paid: string;
    carried: string;
    batch_description: string | null;
  }>(sql`
    SELECT c.id::text, c.unit_id::text, ct.code AS type_code,
           c.amount::numeric(18,2)::text AS amount,
           c.open_amount::numeric(18,2)::text AS open_amount,
           al.paid::numeric(18,2)::text AS paid,
           (${sql.raw(CARRIED_AMOUNT)})::numeric(18,2)::text AS carried,
           cb.description AS batch_description
    FROM charge c
    JOIN charge_type ct ON ct.id = c.charge_type_id
    LEFT JOIN charge_batch cb ON cb.id = c.charge_batch_id
    ${sql.raw(POSTED_PAID_JOIN)}
    WHERE c.tenant_id = ${scope.tenantId}
      AND c.site_id = ${scope.siteId}
      AND c.period = ${scope.period}
      AND c.status <> 'CANCELLED'
      ${scope.unitId ? sql`AND c.unit_id = ${scope.unitId}` : sql``}
    ORDER BY c.id
    FOR UPDATE OF c
  `);
  return result.rows.map((r) => ({
    id: Number(r.id),
    unitId: Number(r.unit_id),
    typeCode: r.type_code,
    amount: r.amount,
    openAmount: r.open_amount,
    paid: r.paid,
    carried: r.carried,
    batchDescription: r.batch_description,
  }));
}

export function assertCancellable(rows: PeriodChargeState[], what: "Dönem" | "Daire"): void {
  if (rows.some((r) => !money(r.paid).isZero())) {
    throw new AppError(
      "HAS_PAYMENT",
      `${what} için tahsilat var. Önce tahsilatı iptal edin, sonra yeniden deneyin.`,
      409,
    );
  }
  if (rows.some((r) => !signedMoney(r.carried).isZero())) {
    throw new AppError(
      "HAS_CARRY_FORWARD",
      `${what} borcu sonraki döneme devredilmiş. Önce sonraki dönemden çıkarın.`,
      409,
    );
  }
}

/** İptal edilen devir satırlarını kaynak döneme geri açar; yerine konamayan tutarı döner. */
export async function restoreCarriedDebt(
  tx: DbTransaction,
  input: { tenantId: number; siteId: number; userId: number; cancelled: PeriodChargeState[] },
): Promise<string> {
  let unrestored = Money.zero();
  for (const row of input.cancelled) {
    const period = carrySourceOf(row.batchDescription);
    if (!period) continue;
    const source = await loadPeriodCharges(tx, {
      tenantId: input.tenantId,
      siteId: input.siteId,
      period,
      unitId: row.unitId,
    });
    const plan = planCarryRestore(source, row.amount);
    for (const line of plan.lines) {
      await tx
        .update(charges)
        .set({
          openAmount: line.openAmount,
          status: line.status,
          updatedAt: new Date(),
          updatedBy: input.userId,
        })
        .where(eq(charges.id, line.chargeId));
    }
    unrestored = unrestored.plus(signedMoney(plan.unrestored));
  }
  return moneyToString(unrestored);
}
