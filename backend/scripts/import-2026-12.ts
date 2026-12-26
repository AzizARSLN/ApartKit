import { and, eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.js";
import {
  chargeTypes,
  charges,
  kurums,
  persons,
  sites,
  unitOccupancies,
  unitOwnerships,
  units,
} from "../src/db/schema/index.js";

type RowDef = {
  unitNo: string;
  aidat: number; // 0 if exempt
  diger: number; // positive = devir, negative = fazla yatan
  yakit: number;
  expectedTotal: number;
  note: string;
  residentFirst: string;
  residentLast: string;
  residentRole?: "OWNER" | "RENTER";
  secondaryFirst?: string;
  secondaryLast?: string;
  secondaryRole?: "OWNER" | "RENTER";
  managementRole?: "MANAGER" | "ASSISTANT_MANAGER";
};

const ROWS: RowDef[] = [
  { unitNo: "1", aidat: 2500.0, diger: 4006.0, yakit: 2839.34, expectedTotal: 9345.34, note: "Diğer Aydan Devir", residentFirst: "NECİBEGÜL", residentLast: "BURAN" },
  { unitNo: "2", aidat: 2500.0, diger: 0, yakit: 1958.46, expectedTotal: 4458.46, note: "", residentFirst: "AYGEN", residentLast: "SAĞLICAN" },
  { unitNo: "3", aidat: 2500.0, diger: 0, yakit: 3967.06, expectedTotal: 6467.06, note: "", residentFirst: "UĞUR", residentLast: "BİCAN" },
  { unitNo: "4", aidat: 2500.0, diger: 0, yakit: 1978.51, expectedTotal: 4478.51, note: "Uğur Doğan kira", residentFirst: "HÜSEYİN", residentLast: "ERDOĞAN", residentRole: "OWNER", secondaryFirst: "UĞUR", secondaryLast: "DOĞAN", secondaryRole: "RENTER" },
  { unitNo: "5", aidat: 2500.0, diger: 0, yakit: 2171.35, expectedTotal: 4671.35, note: "", residentFirst: "İBRAHİM", residentLast: "PAKMAK" },
  { unitNo: "6", aidat: 2500.0, diger: 0, yakit: 2293.23, expectedTotal: 4793.23, note: "", residentFirst: "ÖZGÜR", residentLast: "ÖZEL" },
  { unitNo: "7", aidat: 0, diger: 0, yakit: 2823.92, expectedTotal: 2823.92, note: "YÖNETİCİ", residentFirst: "AZİZ", residentLast: "ARSLAN", managementRole: "MANAGER" },
  { unitNo: "8", aidat: 2500.0, diger: 0, yakit: 724.1, expectedTotal: 3224.1, note: "", residentFirst: "ÖMER EMRE", residentLast: "DEMİRKALE" },
  { unitNo: "9", aidat: 0, diger: 0, yakit: 1930.5, expectedTotal: 1930.5, note: "YÖNETİCİ YRD", residentFirst: "Y.EMRE", residentLast: "KARS", managementRole: "ASSISTANT_MANAGER", secondaryFirst: "MUSTAFA", secondaryLast: "KOCA", secondaryRole: "OWNER" },
  { unitNo: "10", aidat: 2500.0, diger: 0, yakit: 2927.28, expectedTotal: 5427.28, note: "", residentFirst: "YUSUF", residentLast: "KOPARICI" },
  { unitNo: "11", aidat: 2500.0, diger: 0, yakit: 674.93, expectedTotal: 3174.93, note: "", residentFirst: "OKTAY", residentLast: "KÜÇÜKASLAN" },
  { unitNo: "12", aidat: 2500.0, diger: 0, yakit: 2266.81, expectedTotal: 4766.81, note: "", residentFirst: "ECE", residentLast: "ÖZTÜRK", secondaryFirst: "İLKER KEMAL", secondaryLast: "ÖZTÜRK", secondaryRole: "OWNER" },
  { unitNo: "13", aidat: 2500.0, diger: 10907.75, yakit: 3457.77, expectedTotal: 16865.52, note: "Diğer Aydan Devir", residentFirst: "BÜLENT", residentLast: "ATICI" },
  { unitNo: "14", aidat: 2500.0, diger: 0, yakit: 1416.97, expectedTotal: 3916.97, note: "", residentFirst: "AYSEL", residentLast: "GÜLER" },
  { unitNo: "15", aidat: 2500.0, diger: 0, yakit: 1625.24, expectedTotal: 4125.24, note: "", residentFirst: "ALAADDİN", residentLast: "MAHMAT" },
  { unitNo: "16", aidat: 2500.0, diger: 0, yakit: 1658.98, expectedTotal: 4158.98, note: "", residentFirst: "CUMALİ", residentLast: "ÇETİNKAYA" },
  { unitNo: "17", aidat: 2500.0, diger: -3526.0, yakit: 3025.82, expectedTotal: 1999.82, note: "Fazla Yatan", residentFirst: "RESUL", residentLast: "SAVAŞ" },
  { unitNo: "18", aidat: 2500.0, diger: 0, yakit: 2479.89, expectedTotal: 4979.89, note: "", residentFirst: "İHSAN", residentLast: "GÜROCAK" },
  { unitNo: "19", aidat: 2500.0, diger: 0, yakit: 1247.27, expectedTotal: 3747.27, note: "", residentFirst: "NİHAT", residentLast: "AYDIN" },
  { unitNo: "20", aidat: 2500.0, diger: -30.36, yakit: 2604.66, expectedTotal: 5074.3, note: "Fazla Yatan", residentFirst: "BARIŞ", residentLast: "DAĞISTAN" },
  { unitNo: "21", aidat: 2500.0, diger: 0, yakit: 2229.78, expectedTotal: 4729.78, note: "", residentFirst: "GÜZEL", residentLast: "AYTAÇ" },
  { unitNo: "22", aidat: 2500.0, diger: 0, yakit: 2089.59, expectedTotal: 4589.59, note: "", residentFirst: "YAVUZ", residentLast: "AKDOĞAN" },
  { unitNo: "23", aidat: 2500.0, diger: 0, yakit: 1123.86, expectedTotal: 3623.86, note: "", residentFirst: "MUHSİN", residentLast: "ERÇIKTI" },
  { unitNo: "24", aidat: 2500.0, diger: 0, yakit: 2070.88, expectedTotal: 4570.88, note: "", residentFirst: "ÜMİT", residentLast: "GÜLER" },
  { unitNo: "25", aidat: 2500.0, diger: -37.28, yakit: 1692.92, expectedTotal: 4155.64, note: "Fazla Yatan", residentFirst: "SATILMIŞ", residentLast: "DEDE" },
  { unitNo: "26", aidat: 2500.0, diger: 0, yakit: 1620.61, expectedTotal: 4120.61, note: "", residentFirst: "OSMAN", residentLast: "GÜVENÇ" },
  { unitNo: "27", aidat: 2500.0, diger: 0, yakit: 1094.55, expectedTotal: 3594.55, note: "", residentFirst: "MUSTAFA", residentLast: "YÜCEL" },
  { unitNo: "28", aidat: 2500.0, diger: 0, yakit: 2104.82, expectedTotal: 4604.82, note: "", residentFirst: "OKAN", residentLast: "ÖZKAN" },
  { unitNo: "29", aidat: 2500.0, diger: 0, yakit: 1987.58, expectedTotal: 4487.58, note: "", residentFirst: "BAKİ", residentLast: "YILDIZ" },
  { unitNo: "30", aidat: 2500.0, diger: -730.3, yakit: 2538.52, expectedTotal: 4308.22, note: "Fazla Yatan", residentFirst: "SİNAN", residentLast: "GÜNYÜZÜ" },
  { unitNo: "31", aidat: 2500.0, diger: 3346.38, yakit: 579.28, expectedTotal: 6425.66, note: "Diğer Aydan Devir", residentFirst: "TAYFUN", residentLast: "ÖZTÜRK", residentRole: "RENTER", secondaryFirst: "YASİN", secondaryLast: "EV SAHİBİ", secondaryRole: "OWNER" },
  { unitNo: "32", aidat: 2500.0, diger: -139.71, yakit: 3284.99, expectedTotal: 5645.28, note: "Fazla Yatan", residentFirst: "FUAT", residentLast: "KARAPINAR" },
  { unitNo: "33", aidat: 2500.0, diger: -37682.97, yakit: 4150.9, expectedTotal: -31032.07, note: "Fazla Yatan", residentFirst: "ATIF", residentLast: "ER" },
  { unitNo: "KD", aidat: 0, diger: 3318.14, yakit: 0, expectedTotal: 3318.14, note: "Diğer Aydan Devir - Kapıcı Dairesi", residentFirst: "ÜNAL", residentLast: "AKKUŞ (KAPICI)" },
];

const PERIOD = "2026-12";
const DUE_AIDAT = new Date("2026-12-10T23:59:59.000Z");
const DUE_YAKIT = new Date("2026-12-09T23:59:59.000Z");

function toFixed2(n: number): string {
  return n.toFixed(2);
}

async function ensureChargeType(tenantId: number, code: string, name: string, category: string) {
  const [existing] = await db
    .select()
    .from(chargeTypes)
    .where(and(eq(chargeTypes.tenantId, tenantId), eq(chargeTypes.code, code)))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(chargeTypes)
    .values({ tenantId, code, name, category })
    .returning();
  return created;
}

async function findOrCreatePerson(
  tenantId: number,
  firstName: string,
  lastName: string,
  managementRole?: "MANAGER" | "ASSISTANT_MANAGER",
) {
  const [existing] = await db
    .select()
    .from(persons)
    .where(
      and(
        eq(persons.tenantId, tenantId),
        eq(persons.firstName, firstName),
        eq(persons.lastName, lastName),
      ),
    )
    .limit(1);
  if (existing) {
    if (managementRole && existing.managementRole !== managementRole) {
      const [updated] = await db
        .update(persons)
        .set({ managementRole })
        .where(eq(persons.id, existing.id))
        .returning();
      return updated;
    }
    return existing;
  }
  const [created] = await db
    .insert(persons)
    .values({
      tenantId,
      firstName,
      lastName,
      managementRole: managementRole ?? null,
    })
    .returning();
  return created;
}

async function linkPersonToUnit(
  tenantId: number,
  unitId: number,
  personId: number,
  role: "OWNER" | "RENTER",
) {
  const now = new Date("2026-12-01T00:00:00.000Z");
  if (role === "OWNER") {
    const [existing] = await db
      .select()
      .from(unitOwnerships)
      .where(and(eq(unitOwnerships.unitId, unitId), eq(unitOwnerships.personId, personId)))
      .limit(1);
    if (!existing) {
      await db.insert(unitOwnerships).values({
        tenantId,
        unitId,
        personId,
        startDate: now,
        isPrimary: true,
        shareRate: "1",
      });
    }
  } else {
    const [existing] = await db
      .select()
      .from(unitOccupancies)
      .where(and(eq(unitOccupancies.unitId, unitId), eq(unitOccupancies.personId, personId)))
      .limit(1);
    if (!existing) {
      await db.insert(unitOccupancies).values({
        tenantId,
        unitId,
        personId,
        occupancyType: "RENTER",
        startDate: now,
      });
    }
  }
}

async function main() {
  // 1) Self-check math before touching DB
  for (const r of ROWS) {
    const sum = Number((r.aidat + r.diger + r.yakit).toFixed(2));
    if (sum !== r.expectedTotal) {
      throw new Error(`Matematik hatası Daire ${r.unitNo}: ${sum} !== ${r.expectedTotal}`);
    }
  }
  console.log(`Math check OK for all ${ROWS.length} rows.`);

  const [kurum] = await db.select().from(kurums).limit(1);
  if (!kurum) throw new Error("Kurum bulunamadı. Önce db:seed çalıştırın.");
  const [site] = await db.select().from(sites).where(eq(sites.tenantId, kurum.id)).limit(1);
  if (!site) throw new Error("Site bulunamadı. Önce db:seed çalıştırın.");

  const tenantId = kurum.id;
  const siteId = site.id;

  const aidatType = await ensureChargeType(tenantId, "AIDAT", "Aidat", "DUES");
  const yakitType = await ensureChargeType(tenantId, "YAKIT", "Yakıt", "FUEL");
  const digerType = await ensureChargeType(tenantId, "DIGER", "Diğer Aydan Devir / Fazla Ödeme", "EXTRA");

  let createdUnits = 0;
  let createdCharges = 0;
  let totalAidat = 0;
  let totalYakit = 0;
  let totalDiger = 0;

  for (const r of ROWS) {
    let [unit] = await db
      .select()
      .from(units)
      .where(and(eq(units.tenantId, tenantId), eq(units.siteId, siteId), eq(units.unitNo, r.unitNo)))
      .limit(1);
    if (!unit) {
      [unit] = await db
        .insert(units)
        .values({ tenantId, siteId, unitNo: r.unitNo, status: "ACTIVE" })
        .returning();
      createdUnits++;
    }

    const primary = await findOrCreatePerson(tenantId, r.residentFirst, r.residentLast, r.managementRole);
    await linkPersonToUnit(tenantId, unit.id, primary.id, r.residentRole ?? "OWNER");

    if (r.secondaryFirst && r.secondaryLast) {
      const secondary = await findOrCreatePerson(tenantId, r.secondaryFirst, r.secondaryLast);
      await linkPersonToUnit(tenantId, unit.id, secondary.id, r.secondaryRole ?? "RENTER");
    }

    // Replace existing 2026-12 charges for idempotency
    await db
      .delete(charges)
      .where(and(eq(charges.tenantId, tenantId), eq(charges.siteId, siteId), eq(charges.unitId, unit.id), eq(charges.period, PERIOD)));

    if (r.aidat !== 0) {
      await db.insert(charges).values({
        tenantId,
        siteId,
        unitId: unit.id,
        chargeTypeId: aidatType.id,
        period: PERIOD,
        amount: toFixed2(r.aidat),
        openAmount: toFixed2(r.aidat),
        dueDate: DUE_AIDAT,
        status: "OPEN",
        description: `${PERIOD} Aidat`,
      });
      createdCharges++;
      totalAidat += r.aidat;
    }

    if (r.diger !== 0) {
      await db.insert(charges).values({
        tenantId,
        siteId,
        unitId: unit.id,
        chargeTypeId: digerType.id,
        period: PERIOD,
        amount: toFixed2(r.diger),
        openAmount: toFixed2(r.diger),
        dueDate: DUE_AIDAT,
        status: "OPEN",
        description: r.diger > 0 ? `${PERIOD} Diğer Aydan Devir` : `${PERIOD} Fazla Yatan`,
        note: r.note || null,
      });
      createdCharges++;
      totalDiger += r.diger;
    }

    if (r.yakit !== 0) {
      await db.insert(charges).values({
        tenantId,
        siteId,
        unitId: unit.id,
        chargeTypeId: yakitType.id,
        period: PERIOD,
        amount: toFixed2(r.yakit),
        openAmount: toFixed2(r.yakit),
        dueDate: DUE_YAKIT,
        status: "OPEN",
        description: `${PERIOD} Yakıt`,
      });
      createdCharges++;
      totalYakit += r.yakit;
    }
  }

  console.log({
    kurum: kurum.name,
    siteId,
    period: PERIOD,
    unitsProcessed: ROWS.length,
    createdUnits,
    createdCharges,
    totalAidat: toFixed2(totalAidat),
    totalDiger: toFixed2(totalDiger),
    totalYakit: toFixed2(totalYakit),
    grandTotal: toFixed2(totalAidat + totalDiger + totalYakit),
  });

  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
