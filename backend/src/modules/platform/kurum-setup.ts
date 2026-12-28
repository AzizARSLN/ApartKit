import { and, eq } from "drizzle-orm";
import type { db } from "../../db/client.js";
import { chargeTypes, expenseCategories } from "../../db/schema/index.js";

/** Her sitenin çalışması için gereken hazır tanımlar: borç türleri ve gider kalemleri */
export async function ensureKurumDefaults(tx: Pick<typeof db, "select" | "insert">, tenantId: number): Promise<void> {
  const typeDefs = [
    { code: "AIDAT", name: "Aidat", category: "DUES" },
    { code: "YAKIT", name: "Yakıt", category: "FUEL" },
    { code: "DIGER", name: "Site İşi / Diğer", category: "EXTRA" },
    { code: "EK", name: "Ek Ödeme", category: "EXTRA" },
  ] as const;

  for (const def of typeDefs) {
    const [existing] = await tx
      .select()
      .from(chargeTypes)
      .where(and(eq(chargeTypes.tenantId, tenantId), eq(chargeTypes.code, def.code)))
      .limit(1);
    if (!existing) {
      await tx.insert(chargeTypes).values({
        tenantId: tenantId,
        code: def.code,
        name: def.name,
        category: def.category,
      });
    }
  }

  const categoryDefs = [
    { code: "GENEL", name: "Genel Gider" },
    { code: "SU", name: "Su (ASKİ)" },
    { code: "ELEKTRIK", name: "Elektrik" },
    { code: "SGK", name: "SGK / Personel" },
    { code: "INTERNET", name: "İnternet / Telekom" },
    { code: "BANKA_MASRAF", name: "Banka Masrafı" },
    { code: "BAKIM", name: "Bakım / Onarım" },
  ] as const;

  for (const def of categoryDefs) {
    const [existing] = await tx
      .select()
      .from(expenseCategories)
      .where(and(eq(expenseCategories.tenantId, tenantId), eq(expenseCategories.code, def.code)))
      .limit(1);
    if (!existing) {
      await tx.insert(expenseCategories).values({
        tenantId: tenantId,
        code: def.code,
        name: def.name,
      });
    }
  }
}
