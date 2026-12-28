import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { userRoles } from "../../db/schema/index.js";
import type { SystemRole } from "../../shared/auth/rbac.js";

type Tx = Pick<typeof db, "select" | "insert" | "delete" | "execute">;

/** Sakinin yetkisi: malik ya da kiracı; yönetim görevi varsa o görevin yetkisi de eklenir. */
export function rolesForResident(isRenter: boolean, managementRole: string | null): SystemRole[] {
  const roles: SystemRole[] = [isRenter ? "RENTER" : "OWNER"];
  if (managementRole === "MANAGER") roles.push("SITE_MANAGER");
  if (managementRole === "ASSISTANT_MANAGER") roles.push("BOARD_MEMBER");
  return roles;
}

/** Sakin hesabının yetkilerini daire bağına ve yönetim görevine göre ayarlar. */
export async function syncResidentRoles(tx: Tx, tenantId: number, userId: number, personId: number): Promise<void> {
  const result = await tx.execute<{ management_role: string | null; is_renter: boolean }>(sql`
    SELECT p.management_role,
      EXISTS (
        SELECT 1 FROM unit_occupancy o
        WHERE o.person_id = p.id AND o.tenant_id = p.tenant_id AND o.occupancy_type = 'TENANT'
          AND (o.end_date IS NULL OR o.end_date > now())
      ) AND NOT EXISTS (
        SELECT 1 FROM unit_ownership w
        WHERE w.person_id = p.id AND w.tenant_id = p.tenant_id AND (w.end_date IS NULL OR w.end_date > now())
      ) AS is_renter
    FROM person p WHERE p.id = ${personId} AND p.tenant_id = ${tenantId} AND p.deleted_at IS NULL
  `);
  const person = result.rows[0];
  const wanted = new Set<string>(person ? rolesForResident(person.is_renter, person.management_role) : []);
  const current = await tx
    .select({ id: userRoles.id, role: userRoles.role })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), eq(userRoles.tenantId, tenantId)));
  for (const row of current) {
    if (!wanted.delete(row.role)) await tx.delete(userRoles).where(eq(userRoles.id, row.id));
  }
  if (wanted.size > 0) {
    await tx.insert(userRoles).values([...wanted].map((role) => ({ tenantId, userId, role, siteId: null })));
  }
}
