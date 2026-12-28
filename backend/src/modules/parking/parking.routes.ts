import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, type DbTransaction } from "../../db/client.js";
import {
  blocks,
  parkingAssignments,
  parkingRequests,
  parkingRotationPlans,
  parkingSpots,
  parkingZones,
  units,
} from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId, requirePermission } from "../../shared/auth/auth-guards.js";
import { Permission } from "../../shared/auth/rbac.js";
import { assertSiteInTenant } from "../../shared/auth/site-scope.js";
import { sites } from "../../db/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";
import { computeParkingRotation, type ParkingArea, type SpotType } from "./rotation.js";

type Executor = typeof db | DbTransaction;

const ZoneTypeSchema = z.enum(["COVERED", "OPEN"]);
const SpotTypeSchema = z.enum(["STANDARD", "DISABLED", "EV", "MOTORCYCLE"]);
const SpotStatusSchema = z.enum(["ACTIVE", "MAINTENANCE", "RESERVED"]);
export const VehicleTypeSchema = z.enum(["AUTOMOBILE", "SUV", "MOTORCYCLE", "ELECTRIC", "VAN"]);
const CurrentAreaSchema = z.enum(["COVERED", "OPEN", "NONE"]);
const PrioritySchema = z.enum(["NORMAL", "DISABLED"]);
const RequestStatusSchema = z.enum(["PENDING", "APPROVED", "WAITLIST", "REJECTED", "CANCELLED"]);

const DateInputSchema = z.string().trim().min(8).pipe(z.coerce.date());
const LIVE_REQUEST_STATUSES = ["PENDING", "WAITLIST", "APPROVED"];

function isUniqueViolation(error: unknown): boolean {
  for (let e = error as { code?: string; cause?: unknown } | undefined;e;e = e.cause as typeof e) {
    if (e.code === "23505") return true;
  }
  return false;
}

function spotNoTaken(spotNo: string): AppError {
  return new AppError("SPOT_NO_EXISTS", `${spotNo} numarası bu alanda zaten var. Başka bir numara girin.`, 409);
}

/** Aynı sitenin otopark yazmalarını sıraya sokar. */
export async function lockSiteParking(tx: DbTransaction, siteId: number): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('parking'), ${siteId}::int)`);
}

/** Boşluk ve yazım farkı aynı plakayı iki kayıt yapmasın. */
const plateKey = (plate: string) => plate.replace(/\s+/g, "").toUpperCase();

export async function assertPlateFree(
  executor: Executor,
  input: { tenantId: number; siteId: number; termYear: number; plate: string; exceptRequestId?: number },
): Promise<void> {
  const rows = await executor
    .select({ id: parkingRequests.id, plate: parkingRequests.plate, unitNo: units.unitNo })
    .from(parkingRequests)
    .innerJoin(units, eq(units.id, parkingRequests.unitId))
    .where(
      and(
        eq(parkingRequests.tenantId, input.tenantId),
        eq(parkingRequests.siteId, input.siteId),
        eq(parkingRequests.termYear, input.termYear),
        inArray(parkingRequests.status, LIVE_REQUEST_STATUSES),
      ),
    );
  const clash = rows.find(
    (r) => r.id !== input.exceptRequestId && plateKey(r.plate) === plateKey(input.plate),
  );
  if (clash) {
    throw new AppError(
      "DUPLICATE_REQUEST",
      `${clash.plate} plakası için ${input.termYear} yılında Daire ${clash.unitNo} adına talep var. O talebi düzenleyin.`,
      409,
    );
  }
}

/** Yeri boşalan talebi yeniden değerlendirmeye alır. */
async function reopenRequest(tx: DbTransaction, tenantId: number, requestId: number | null): Promise<void> {
  if (!requestId) return;
  await tx
    .update(parkingRequests)
    .set({ status: "PENDING", assignedSpotId: null })
    .where(and(eq(parkingRequests.id, requestId), eq(parkingRequests.tenantId, tenantId)));
}

async function ensureDefaultZones(tenantId: number, siteId: number) {
  const existing = await db
    .select()
    .from(parkingZones)
    .where(and(eq(parkingZones.tenantId, tenantId), eq(parkingZones.siteId, siteId)));
  if (existing.length > 0) return existing;

  const inserted = await db
    .insert(parkingZones)
    .values([
      {
        tenantId,
        siteId,
        code: "COVERED",
        name: "Kapalı Otopark",
        zoneType: "COVERED",
        description: "Bina altı / kapalı otopark alanı",
      },
      {
        tenantId,
        siteId,
        code: "OPEN",
        name: "Açık Otopark",
        zoneType: "OPEN",
        description: "Site içi açık otopark alanı",
      },
    ])
    .onConflictDoNothing()
    .returning();
  if (inserted.length > 0) return inserted;
  return db
    .select()
    .from(parkingZones)
    .where(and(eq(parkingZones.tenantId, tenantId), eq(parkingZones.siteId, siteId)));
}

async function resolveSiteId(tenantId: number, siteId?: number): Promise<number> {
  if (siteId) {
    await assertSiteInTenant(tenantId, siteId);
    return siteId;
  }
  const [site] = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.tenantId, tenantId))
    .limit(1);
  if (!site) throw new AppError("SITE_NOT_FOUND", "Site bulunamadı.", 404);
  return site.id;
}

export function normalizePlate(plate: string): string {
  return plate.trim().replace(/\s+/g, " ").toUpperCase();
}

function auditMeta(request: { ip: string; headers: Record<string, unknown>; authUser: { id: number } }) {
  const agent = request.headers["user-agent"];
  return {
    userId: request.authUser.id,
    ipAddress: request.ip,
    userAgent: typeof agent === "string" ? agent : null,
  };
}

export async function parkingRoutes(app: FastifyInstance): Promise<void> {
  // GET /parking/zones?siteId=
  app.get(
    "/parking/zones",
    { preHandler: [authenticate, requirePermission(Permission.SITE_READ)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const q = z.object({ siteId: z.coerce.number().int().positive().optional() }).parse(request.query);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? q.siteId);
      const zones = await ensureDefaultZones(tenantId, siteId);
      const spots = await db
        .select()
        .from(parkingSpots)
        .where(and(eq(parkingSpots.tenantId, tenantId), eq(parkingSpots.siteId, siteId)))
        .orderBy(asc(parkingSpots.sortOrder), asc(parkingSpots.spotNo));

      const grouped = zones
        .sort((a, b) => (a.zoneType === b.zoneType ? a.id - b.id : a.zoneType === "COVERED" ? -1 : 1))
        .map((zItem) => ({
          ...zItem,
          spots: spots.filter((s) => s.zoneId === zItem.id),
        }));
      return { siteId, items: grouped };
    },
  );

  // POST /parking/spots (single)
  app.post(
    "/parking/spots",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request, reply) => {
      const tenantId = getTenantId(request);
      const body = z
        .object({
          zoneId: z.coerce.number().int().positive(),
          spotNo: z.string().trim().min(1).max(32),
          spotType: SpotTypeSchema.default("STANDARD"),
          status: SpotStatusSchema.default("ACTIVE"),
          sortOrder: z.coerce.number().int().min(0).default(0),
          note: z.string().max(500).optional(),
        })
        .parse(request.body);

      const [zone] = await db
        .select()
        .from(parkingZones)
        .where(and(eq(parkingZones.id, body.zoneId), eq(parkingZones.tenantId, tenantId)))
        .limit(1);
      if (!zone) throw new AppError("ZONE_NOT_FOUND", "Otopark alanı bulunamadı.", 404);

      const [created] = await db
        .insert(parkingSpots)
        .values({
          tenantId,
          siteId: zone.siteId,
          zoneId: zone.id,
          spotNo: body.spotNo.toUpperCase(),
          spotType: body.spotType,
          status: body.status,
          sortOrder: body.sortOrder,
          note: body.note ?? null,
        })
        .onConflictDoNothing()
        .returning();
      if (!created) throw spotNoTaken(body.spotNo.toUpperCase());

      await writeAudit(db, {
        tenantId,
        siteId: zone.siteId,
        userId: request.authUser.id,
        action: "PARKING_SPOT_CREATE",
        entityType: "parking_spot",
        entityId: created.id,
        newData: created,
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
      });

      return reply.status(201).send(created);
    },
  );

  // POST /parking/spots/bulk — e.g. K-01..K-20
  app.post(
    "/parking/spots/bulk",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request, reply) => {
      const tenantId = getTenantId(request);
      const body = z
        .object({
          zoneId: z.coerce.number().int().positive(),
          prefix: z.string().trim().max(12).default(""),
          startNo: z.coerce.number().int().min(1).max(999).default(1),
          count: z.coerce.number().int().min(1).max(200),
          padDigits: z.coerce.number().int().min(1).max(4).default(2),
          spotType: SpotTypeSchema.default("STANDARD"),
        })
        .parse(request.body);

      const [zone] = await db
        .select()
        .from(parkingZones)
        .where(and(eq(parkingZones.id, body.zoneId), eq(parkingZones.tenantId, tenantId)))
        .limit(1);
      if (!zone) throw new AppError("ZONE_NOT_FOUND", "Otopark alanı bulunamadı.", 404);

      const values = Array.from({ length: body.count }, (_, i) => {
        const num = body.startNo + i;
        const spotNo = `${body.prefix}${String(num).padStart(body.padDigits, "0")}`.toUpperCase();
        return {
          tenantId,
          siteId: zone.siteId,
          zoneId: zone.id,
          spotNo,
          spotType: body.spotType,
          status: "ACTIVE",
          sortOrder: num,
        };
      });

      const created = await db.insert(parkingSpots).values(values).onConflictDoNothing().returning();
      if (created.length > 0) {
        await writeAudit(db, {
          tenantId,
          siteId: zone.siteId,
          ...auditMeta(request),
          action: "PARKING_SPOT_BULK_CREATE",
          entityType: "parking_zone",
          entityId: zone.id,
          newData: { spotNos: created.map((c) => c.spotNo) },
        });
      }
      return reply
        .status(201)
        .send({ createdCount: created.length, skippedCount: values.length - created.length, items: created });
    },
  );

  // PATCH /parking/spots/:id
  app.patch(
    "/parking/spots/:id",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      const body = z
        .object({
          spotNo: z.string().trim().min(1).max(32).optional(),
          spotType: SpotTypeSchema.optional(),
          status: SpotStatusSchema.optional(),
          sortOrder: z.coerce.number().int().min(0).optional(),
          note: z.string().max(500).nullable().optional(),
        })
        .parse(request.body);

      const [updated] = await db
        .update(parkingSpots)
        .set({
          ...(body.spotNo !== undefined ? { spotNo: body.spotNo.toUpperCase() } : {}),
          ...(body.spotType !== undefined ? { spotType: body.spotType } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
          ...(body.note !== undefined ? { note: body.note } : {}),
        })
        .where(and(eq(parkingSpots.id, id), eq(parkingSpots.tenantId, tenantId)))
        .returning()
        .catch((error: unknown) => {
          throw isUniqueViolation(error) ? spotNoTaken(body.spotNo?.toUpperCase() ?? "") : error;
        });
      if (!updated) throw new AppError("SPOT_NOT_FOUND", "Park yeri bulunamadı.", 404);
      await writeAudit(db, {
        tenantId,
        siteId: updated.siteId,
        ...auditMeta(request),
        action: "PARKING_SPOT_UPDATE",
        entityType: "parking_spot",
        entityId: updated.id,
        newData: updated,
      });
      return updated;
    },
  );

  // DELETE /parking/spots/:id
  app.delete(
    "/parking/spots/:id",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      return db.transaction(async (tx) => {
        const [spot] = await tx
          .select()
          .from(parkingSpots)
          .where(and(eq(parkingSpots.id, id), eq(parkingSpots.tenantId, tenantId)))
          .limit(1);
        if (!spot) throw new AppError("SPOT_NOT_FOUND", "Park yeri bulunamadı.", 404);
        await lockSiteParking(tx, spot.siteId);

        // Silme, tahsis kayıtlarını da götürür; geçmiş dağıtım kaybolmasın.
        const used = await tx
          .selectDistinct({ year: parkingAssignments.termYear })
          .from(parkingAssignments)
          .where(eq(parkingAssignments.spotId, id));
        if (used.length > 0) {
          const years = used.map((u) => u.year).sort().join(", ");
          throw new AppError(
            "SPOT_IN_USE",
            `${spot.spotNo} yerinin tahsis kaydı var (${years}), silinemez. Kullanımdan kaldırmak için durumunu "Bakımda" yapın.`,
            409,
          );
        }
        await tx.delete(parkingSpots).where(eq(parkingSpots.id, id));
        await writeAudit(tx, {
          tenantId,
          siteId: spot.siteId,
          ...auditMeta(request),
          action: "PARKING_SPOT_DELETE",
          entityType: "parking_spot",
          entityId: id,
          oldData: spot,
        });
        return { ok: true, id };
      });
    },
  );

  // GET /parking/requests?siteId=&year=
  app.get(
    "/parking/requests",
    { preHandler: [authenticate, requirePermission(Permission.SITE_READ)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const q = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          year: z.coerce.number().int().min(2000).max(2100).optional(),
        })
        .parse(request.query);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? q.siteId);
      const conds = [eq(parkingRequests.tenantId, tenantId), eq(parkingRequests.siteId, siteId)];
      if (q.year) conds.push(eq(parkingRequests.termYear, q.year));

      const rows = await db
        .select({
          id: parkingRequests.id,
          unitId: parkingRequests.unitId,
          unitNo: units.unitNo,
          blockName: blocks.name,
          termYear: parkingRequests.termYear,
          vehicleType: parkingRequests.vehicleType,
          plate: parkingRequests.plate,
          vehicleModel: parkingRequests.vehicleModel,
          currentArea: parkingRequests.currentArea,
          currentSpotId: parkingRequests.currentSpotId,
          requestedArea: parkingRequests.requestedArea,
          requestDate: parkingRequests.requestDate,
          priority: parkingRequests.priority,
          status: parkingRequests.status,
          assignedSpotId: parkingRequests.assignedSpotId,
          note: parkingRequests.note,
          createdAt: parkingRequests.createdAt,
        })
        .from(parkingRequests)
        .innerJoin(units, eq(units.id, parkingRequests.unitId))
        .leftJoin(blocks, eq(blocks.id, units.blockId))
        .where(and(...conds))
        .orderBy(desc(parkingRequests.requestDate), desc(parkingRequests.id));

      return { siteId, items: rows };
    },
  );

  // POST /parking/requests
  app.post(
    "/parking/requests",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request, reply) => {
      const tenantId = getTenantId(request);
      const body = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          unitId: z.coerce.number().int().positive(),
          termYear: z.coerce.number().int().min(2000).max(2100),
          vehicleType: VehicleTypeSchema.default("AUTOMOBILE"),
          plate: z.string().trim().min(3).max(24),
          vehicleModel: z.string().trim().max(120).optional(),
          currentArea: CurrentAreaSchema.default("NONE"),
          currentSpotId: z.coerce.number().int().positive().nullable().optional(),
          requestedArea: ZoneTypeSchema,
          requestDate: DateInputSchema,
          priority: PrioritySchema.default("NORMAL"),
          note: z.string().max(1000).optional(),
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);

      const [unit] = await db
        .select()
        .from(units)
        .where(and(eq(units.id, body.unitId), eq(units.tenantId, tenantId), eq(units.siteId, siteId)))
        .limit(1);
      if (!unit) throw new AppError("UNIT_NOT_FOUND", "Daire bulunamadı.", 404);

      const created = await db.transaction(async (tx) => {
        await lockSiteParking(tx, siteId);
        await assertPlateFree(tx, { tenantId, siteId, termYear: body.termYear, plate: body.plate });
        const [row] = await tx
          .insert(parkingRequests)
          .values({
            tenantId,
            siteId,
            unitId: body.unitId,
            termYear: body.termYear,
            vehicleType: body.vehicleType,
            plate: normalizePlate(body.plate),
            vehicleModel: body.vehicleModel ?? null,
            currentArea: body.currentArea,
            currentSpotId: body.currentSpotId ?? null,
            requestedArea: body.requestedArea,
            requestDate: body.requestDate,
            priority: body.priority,
            status: "PENDING",
            note: body.note ?? null,
            createdBy: request.authUser.id,
          })
          .returning();
        return row;
      });

      await writeAudit(db, {
        tenantId,
        siteId,
        userId: request.authUser.id,
        action: "PARKING_REQUEST_CREATE",
        entityType: "parking_request",
        entityId: created.id,
        newData: created,
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
      });

      return reply.status(201).send(created);
    },
  );

  // PATCH /parking/requests/:id
  app.patch(
    "/parking/requests/:id",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      const body = z
        .object({
          vehicleType: VehicleTypeSchema.optional(),
          plate: z.string().trim().min(3).max(24).optional(),
          vehicleModel: z.string().trim().max(120).nullable().optional(),
          currentArea: CurrentAreaSchema.optional(),
          requestedArea: ZoneTypeSchema.optional(),
          requestDate: DateInputSchema.optional(),
          priority: PrioritySchema.optional(),
          status: RequestStatusSchema.optional(),
          note: z.string().max(1000).nullable().optional(),
        })
        .parse(request.body);

      const [current] = await db
        .select()
        .from(parkingRequests)
        .where(and(eq(parkingRequests.id, id), eq(parkingRequests.tenantId, tenantId)))
        .limit(1);
      if (!current) throw new AppError("REQUEST_NOT_FOUND", "Otopark talebi bulunamadı.", 404);
      if (body.plate !== undefined) {
        await assertPlateFree(db, {
          tenantId,
          siteId: current.siteId,
          termYear: current.termYear,
          plate: body.plate,
          exceptRequestId: id,
        });
      }

      const [updated] = await db
        .update(parkingRequests)
        .set({
          ...(body.vehicleType !== undefined ? { vehicleType: body.vehicleType } : {}),
          ...(body.plate !== undefined ? { plate: normalizePlate(body.plate) } : {}),
          ...(body.vehicleModel !== undefined ? { vehicleModel: body.vehicleModel } : {}),
          ...(body.currentArea !== undefined ? { currentArea: body.currentArea } : {}),
          ...(body.requestedArea !== undefined ? { requestedArea: body.requestedArea } : {}),
          ...(body.requestDate !== undefined ? { requestDate: body.requestDate } : {}),
          ...(body.priority !== undefined ? { priority: body.priority } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.note !== undefined ? { note: body.note } : {}),
        })
        .where(and(eq(parkingRequests.id, id), eq(parkingRequests.tenantId, tenantId)))
        .returning();
      if (!updated) throw new AppError("REQUEST_NOT_FOUND", "Otopark talebi bulunamadı.", 404);
      await writeAudit(db, {
        tenantId,
        siteId: updated.siteId,
        ...auditMeta(request),
        action: "PARKING_REQUEST_UPDATE",
        entityType: "parking_request",
        entityId: id,
        oldData: current,
        newData: updated,
      });
      return updated;
    },
  );

  // DELETE /parking/requests/:id
  app.delete(
    "/parking/requests/:id",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      return db.transaction(async (tx) => {
        const [held] = await tx
          .select({ spotNo: parkingSpots.spotNo })
          .from(parkingAssignments)
          .innerJoin(parkingSpots, eq(parkingSpots.id, parkingAssignments.spotId))
          .where(and(eq(parkingAssignments.requestId, id), eq(parkingAssignments.tenantId, tenantId)))
          .limit(1);
        if (held) {
          throw new AppError(
            "REQUEST_HAS_SPOT",
            `Bu talebe ${held.spotNo} verildi. Talebi silmeden önce yeri boşaltın.`,
            409,
          );
        }
        const [deleted] = await tx
          .delete(parkingRequests)
          .where(and(eq(parkingRequests.id, id), eq(parkingRequests.tenantId, tenantId)))
          .returning();
        if (!deleted) throw new AppError("REQUEST_NOT_FOUND", "Otopark talebi bulunamadı.", 404);
        await writeAudit(tx, {
          tenantId,
          siteId: deleted.siteId,
          ...auditMeta(request),
          action: "PARKING_REQUEST_DELETE",
          entityType: "parking_request",
          entityId: id,
          oldData: deleted,
        });
        return { ok: true, id };
      });
    },
  );

  // GET /parking/plans?siteId=
  app.get(
    "/parking/plans",
    { preHandler: [authenticate, requirePermission(Permission.SITE_READ)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const q = z.object({ siteId: z.coerce.number().int().positive().optional() }).parse(request.query);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? q.siteId);
      const items = await db
        .select()
        .from(parkingRotationPlans)
        .where(and(eq(parkingRotationPlans.tenantId, tenantId), eq(parkingRotationPlans.siteId, siteId)))
        .orderBy(desc(parkingRotationPlans.termYear));
      return { siteId, items };
    },
  );

  // POST /parking/plans (create or update plan for year)
  app.post(
    "/parking/plans",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request, reply) => {
      const tenantId = getTenantId(request);
      const body = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          termYear: z.coerce.number().int().min(2000).max(2100),
          title: z.string().trim().min(2).max(200),
          startUnitNo: z.string().trim().min(1).max(32).default("1"),
          decisionNo: z.string().trim().max(32).optional(),
          decisionDate: DateInputSchema.optional(),
          note: z.string().max(1000).optional(),
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);

      const [existing] = await db
        .select()
        .from(parkingRotationPlans)
        .where(
          and(
            eq(parkingRotationPlans.tenantId, tenantId),
            eq(parkingRotationPlans.siteId, siteId),
            eq(parkingRotationPlans.termYear, body.termYear),
          ),
        )
        .limit(1);

      if (existing) {
        const [updated] = await db
          .update(parkingRotationPlans)
          .set({
            title: body.title,
            startUnitNo: body.startUnitNo,
            decisionNo: body.decisionNo ?? existing.decisionNo,
            decisionDate: body.decisionDate ?? existing.decisionDate,
            note: body.note ?? existing.note,
          })
          .where(eq(parkingRotationPlans.id, existing.id))
          .returning();
        return reply.status(200).send(updated);
      }

      const [created] = await db
        .insert(parkingRotationPlans)
        .values({
          tenantId,
          siteId,
          termYear: body.termYear,
          title: body.title,
          startUnitNo: body.startUnitNo,
          decisionNo: body.decisionNo ?? null,
          decisionDate: body.decisionDate ?? null,
          status: "DRAFT",
          note: body.note ?? null,
          createdBy: request.authUser.id,
        })
        .returning();
      return reply.status(201).send(created);
    },
  );

  // GET /parking/assignments?siteId=&year=
  app.get(
    "/parking/assignments",
    { preHandler: [authenticate, requirePermission(Permission.SITE_READ)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const q = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          year: z.coerce.number().int().min(2000).max(2100),
        })
        .parse(request.query);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? q.siteId);

      const rows = await db
        .select({
          id: parkingAssignments.id,
          planId: parkingAssignments.planId,
          termYear: parkingAssignments.termYear,
          spotId: parkingAssignments.spotId,
          spotNo: parkingSpots.spotNo,
          spotType: parkingSpots.spotType,
          zoneId: parkingZones.id,
          zoneName: parkingZones.name,
          zoneType: parkingZones.zoneType,
          unitId: parkingAssignments.unitId,
          unitNo: units.unitNo,
          blockName: blocks.name,
          requestId: parkingAssignments.requestId,
          vehicleType: parkingAssignments.vehicleType,
          plate: parkingAssignments.plate,
          vehicleModel: parkingAssignments.vehicleModel,
          previousArea: parkingAssignments.previousArea,
          rotationAction: parkingAssignments.rotationAction,
          status: parkingAssignments.status,
          note: parkingAssignments.note,
        })
        .from(parkingAssignments)
        .innerJoin(parkingSpots, eq(parkingSpots.id, parkingAssignments.spotId))
        .innerJoin(parkingZones, eq(parkingZones.id, parkingSpots.zoneId))
        .innerJoin(units, eq(units.id, parkingAssignments.unitId))
        .leftJoin(blocks, eq(blocks.id, units.blockId))
        .where(
          and(
            eq(parkingAssignments.tenantId, tenantId),
            eq(parkingAssignments.siteId, siteId),
            eq(parkingAssignments.termYear, q.year),
            eq(parkingAssignments.status, "ACTIVE"),
          ),
        )
        .orderBy(asc(parkingZones.zoneType), asc(parkingSpots.sortOrder), asc(parkingSpots.spotNo));

      return { siteId, year: q.year, items: rows };
    },
  );

  // POST /parking/assignments/manual — direct assign/update a single spot
  app.post(
    "/parking/assignments/manual",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const body = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          termYear: z.coerce.number().int().min(2000).max(2100),
          spotId: z.coerce.number().int().positive(),
          unitId: z.coerce.number().int().positive(),
          vehicleType: VehicleTypeSchema.default("AUTOMOBILE"),
          plate: z.string().trim().max(24).optional(),
          vehicleModel: z.string().trim().max(120).optional(),
          note: z.string().max(500).optional(),
          /** Dolu yeri başka daireye vermek bilinçli onay ister. */
          replace: z.boolean().default(false),
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);

      return db.transaction(async (tx) => {
        await lockSiteParking(tx, siteId);

        const [spot] = await tx
          .select()
          .from(parkingSpots)
          .where(
            and(
              eq(parkingSpots.id, body.spotId),
              eq(parkingSpots.tenantId, tenantId),
              eq(parkingSpots.siteId, siteId),
            ),
          )
          .limit(1);
        if (!spot) throw new AppError("SPOT_NOT_FOUND", "Park yeri bulunamadı.", 404);
        if (spot.status === "MAINTENANCE") {
          throw new AppError("SPOT_IN_MAINTENANCE", `${spot.spotNo} bakımda. Önce durumunu "Aktif" yapın.`, 409);
        }

        const [unit] = await tx
          .select()
          .from(units)
          .where(and(eq(units.id, body.unitId), eq(units.tenantId, tenantId), eq(units.siteId, siteId)))
          .limit(1);
        if (!unit) throw new AppError("UNIT_NOT_FOUND", "Daire bulunamadı.", 404);

        const termRows = await tx
          .select({ row: parkingAssignments, spotNo: parkingSpots.spotNo, unitNo: units.unitNo })
          .from(parkingAssignments)
          .innerJoin(parkingSpots, eq(parkingSpots.id, parkingAssignments.spotId))
          .innerJoin(units, eq(units.id, parkingAssignments.unitId))
          .where(
            and(
              eq(parkingAssignments.tenantId, tenantId),
              eq(parkingAssignments.siteId, siteId),
              eq(parkingAssignments.termYear, body.termYear),
            ),
          );
        const existing = termRows.find((t) => t.row.spotId === body.spotId);
        if (existing && existing.row.unitId !== body.unitId && !body.replace) {
          throw new AppError(
            "SPOT_OCCUPIED",
            `${spot.spotNo} şu anda Daire ${existing.unitNo} adına kayıtlı. Önce yeri boşaltın.`,
            409,
          );
        }

        const plate = body.plate ? normalizePlate(body.plate) : null;
        const clash = plate
          ? termRows.find(
            (t) => t.row.spotId !== body.spotId && t.row.plate && plateKey(t.row.plate) === plateKey(plate),
          )
          : undefined;
        if (clash) {
          throw new AppError(
            "PLATE_ALREADY_PARKED",
            `${plate} plakasına zaten ${clash.spotNo} verildi (Daire ${clash.unitNo}).`,
            409,
          );
        }

        const liveRequests = await tx
          .select()
          .from(parkingRequests)
          .where(
            and(
              eq(parkingRequests.tenantId, tenantId),
              eq(parkingRequests.siteId, siteId),
              eq(parkingRequests.termYear, body.termYear),
              eq(parkingRequests.unitId, body.unitId),
              inArray(parkingRequests.status, LIVE_REQUEST_STATUSES),
            ),
          );
        const match = plate ? liveRequests.find((r) => plateKey(r.plate) === plateKey(plate)) : undefined;
        const sameUnit = existing?.row.unitId === body.unitId;
        if (existing && existing.row.requestId !== (match?.id ?? null)) {
          await reopenRequest(tx, tenantId, existing.row.requestId);
        }

        const values = {
          unitId: body.unitId,
          requestId: match?.id ?? null,
          vehicleType: body.vehicleType,
          plate,
          vehicleModel:
            body.vehicleModel ?? match?.vehicleModel ?? (sameUnit ? (existing?.row.vehicleModel ?? null) : null),
          previousArea: sameUnit ? (existing?.row.previousArea ?? null) : (match?.currentArea ?? null),
          rotationAction: "MANUAL",
          status: "ACTIVE",
          note: body.note ?? (sameUnit ? (existing?.row.note ?? null) : null),
        };
        const [saved] = existing
          ? await tx
            .update(parkingAssignments)
            .set(values)
            .where(eq(parkingAssignments.id, existing.row.id))
            .returning()
          : await tx
            .insert(parkingAssignments)
            .values({
              ...values,
              tenantId,
              siteId,
              termYear: body.termYear,
              spotId: body.spotId,
              createdBy: request.authUser.id,
            })
            .returning();
        if (match) {
          await tx
            .update(parkingRequests)
            .set({ status: "APPROVED", assignedSpotId: body.spotId })
            .where(eq(parkingRequests.id, match.id));
        }
        await writeAudit(tx, {
          tenantId,
          siteId,
          ...auditMeta(request),
          action: "PARKING_ASSIGN_MANUAL",
          entityType: "parking_assignment",
          entityId: saved.id,
          oldData: existing?.row,
          newData: saved,
        });
        return saved;
      });
    },
  );

  // POST /parking/assignments/:id/move — başka yere taşı; yer doluysa iki araç yer değiştirir
  app.post(
    "/parking/assignments/:id/move",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      const body = z
        .object({
          spotId: z.coerce.number().int().positive(),
          /** Ekranda görülen karşı araç; o arada değiştiyse işlem yapılmaz. */
          swapWithId: z.coerce.number().int().positive().nullable().default(null),
        })
        .parse(request.body);

      return db.transaction(async (tx) => {
        const own = and(eq(parkingAssignments.id, id), eq(parkingAssignments.tenantId, tenantId));
        const [found] = await tx.select().from(parkingAssignments).where(own).limit(1);
        if (!found || (request.activeSiteId && found.siteId !== request.activeSiteId)) {
          throw new AppError("ASSIGNMENT_NOT_FOUND", "Tahsis kaydı bulunamadı.", 404);
        }
        await lockSiteParking(tx, found.siteId);
        const [car] = await tx.select().from(parkingAssignments).where(own).limit(1);
        if (!car) throw new AppError("ASSIGNMENT_NOT_FOUND", "Tahsis kaydı bulunamadı.", 404);
        const [target] = await tx
          .select()
          .from(parkingSpots)
          .where(
            and(
              eq(parkingSpots.id, body.spotId),
              eq(parkingSpots.tenantId, tenantId),
              eq(parkingSpots.siteId, car.siteId),
            ),
          )
          .limit(1);
        if (!target) throw new AppError("SPOT_NOT_FOUND", "Park yeri bulunamadı.", 404);
        if (target.id === car.spotId) throw new AppError("SAME_SPOT", "Araç zaten bu yerde.", 400);
        const [other] = await tx
          .select()
          .from(parkingAssignments)
          .where(
            and(
              eq(parkingAssignments.siteId, car.siteId),
              eq(parkingAssignments.termYear, car.termYear),
              eq(parkingAssignments.spotId, target.id),
            ),
          )
          .limit(1);
        if ((other?.id ?? null) !== body.swapWithId) {
          throw new AppError("SPOT_CHANGED", `${target.spotNo} yerinin durumu değişti. Listeyi yenileyip tekrar deneyin.`, 409);
        }
        if (!other && target.status !== "ACTIVE") {
          throw new AppError("SPOT_NOT_ACTIVE", `${target.spotNo} kullanıma kapalı. Önce durumunu "Aktif" yapın.`, 409);
        }

        // Yıl içinde bir yer tek kayıtta durabildiği için dolu yerde kayıtların içeriği yer değiştirir.
        const contents = (row: typeof car) => ({
          unitId: row.unitId,
          requestId: row.requestId,
          vehicleType: row.vehicleType,
          plate: row.plate,
          vehicleModel: row.vehicleModel,
          previousArea: row.previousArea,
          rotationAction: "MANUAL",
          note: null,
        });
        if (other) {
          await tx.update(parkingAssignments).set(contents(car)).where(eq(parkingAssignments.id, other.id));
          await tx.update(parkingAssignments).set(contents(other)).where(eq(parkingAssignments.id, car.id));
        } else {
          await tx
            .update(parkingAssignments)
            .set({ spotId: target.id, rotationAction: "MANUAL", note: null })
            .where(eq(parkingAssignments.id, car.id));
        }

        // Talep istediği alana girdiyse karşılanmış, girmediyse yedekte sayılır.
        const areaOf = async (spotId: number) => {
          const [row] = await tx
            .select({ area: parkingZones.zoneType })
            .from(parkingSpots)
            .innerJoin(parkingZones, eq(parkingZones.id, parkingSpots.zoneId))
            .where(eq(parkingSpots.id, spotId));
          return row!.area;
        };
        const moved = [{ requestId: car.requestId, spotId: target.id }];
        if (other) moved.push({ requestId: other.requestId, spotId: car.spotId });
        for (const m of moved) {
          if (!m.requestId) continue;
          const area = await areaOf(m.spotId);
          await tx
            .update(parkingRequests)
            .set({
              assignedSpotId: m.spotId,
              status: sql`CASE WHEN ${parkingRequests.requestedArea} = ${area} THEN 'APPROVED' ELSE 'WAITLIST' END`,
            })
            .where(and(eq(parkingRequests.id, m.requestId), eq(parkingRequests.tenantId, tenantId)));
        }
        await writeAudit(tx, {
          tenantId,
          siteId: car.siteId,
          ...auditMeta(request),
          action: other ? "PARKING_SWAP" : "PARKING_MOVE",
          entityType: "parking_assignment",
          entityId: car.id,
          oldData: { car, other: other ?? null },
          newData: { spotId: target.id, spotNo: target.spotNo },
        });
        return { ok: true, swapped: !!other };
      });
    },
  );

  // DELETE /parking/assignments/:id — release spot
  app.delete(
    "/parking/assignments/:id",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      return db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(parkingAssignments)
          .where(and(eq(parkingAssignments.id, id), eq(parkingAssignments.tenantId, tenantId)))
          .returning();
        if (!deleted) throw new AppError("ASSIGNMENT_NOT_FOUND", "Tahsis kaydı bulunamadı.", 404);
        await reopenRequest(tx, tenantId, deleted.requestId);
        await writeAudit(tx, {
          tenantId,
          siteId: deleted.siteId,
          ...auditMeta(request),
          action: "PARKING_RELEASE",
          entityType: "parking_assignment",
          entityId: id,
          oldData: deleted,
        });
        return { ok: true, id };
      });
    },
  );

  async function buildRotationPreview(executor: Executor, params: {
    tenantId: number;
    siteId: number;
    termYear: number;
    startUnitNo: string;
    outUnitNo?: string;
    swapCount?: number | null;
  }) {
    const { tenantId, siteId, termYear, startUnitNo } = params;
    const outUnitNo = params.outUnitNo ?? startUnitNo;

    const spotRows = await executor
      .select({
        id: parkingSpots.id,
        zoneType: parkingZones.zoneType,
        spotNo: parkingSpots.spotNo,
        spotType: parkingSpots.spotType,
        sortOrder: parkingSpots.sortOrder,
        status: parkingSpots.status,
      })
      .from(parkingSpots)
      .innerJoin(parkingZones, eq(parkingZones.id, parkingSpots.zoneId))
      .where(and(eq(parkingSpots.tenantId, tenantId), eq(parkingSpots.siteId, siteId)));
    const unitRows = await executor
      .select({ id: units.id, unitNo: units.unitNo })
      .from(units)
      .where(and(eq(units.tenantId, tenantId), eq(units.siteId, siteId)));
    for (const no of [startUnitNo, outUnitNo]) {
      if (!unitRows.some((u) => u.unitNo.toLocaleLowerCase("tr") === no.toLocaleLowerCase("tr"))) {
        throw new AppError("START_UNIT_NOT_FOUND", `Daire ${no} bu sitede yok. Listeden bir daire seçin.`, 400);
      }
    }
    const prevRows = await executor
      .select({
        unitId: parkingAssignments.unitId,
        spotId: parkingAssignments.spotId,
        area: parkingZones.zoneType,
        plate: parkingAssignments.plate,
        vehicleType: parkingAssignments.vehicleType,
        vehicleModel: parkingAssignments.vehicleModel,
      })
      .from(parkingAssignments)
      .innerJoin(parkingSpots, eq(parkingSpots.id, parkingAssignments.spotId))
      .innerJoin(parkingZones, eq(parkingZones.id, parkingSpots.zoneId))
      .where(
        and(
          eq(parkingAssignments.tenantId, tenantId),
          eq(parkingAssignments.siteId, siteId),
          eq(parkingAssignments.termYear, termYear - 1),
          eq(parkingAssignments.status, "ACTIVE"),
        ),
      )
      .orderBy(asc(parkingSpots.sortOrder), asc(parkingSpots.spotNo));
    const pinnedRows = await executor
      .select({
        spotId: parkingAssignments.spotId,
        spotNo: parkingSpots.spotNo,
        area: parkingZones.zoneType,
        unitId: parkingAssignments.unitId,
        requestId: parkingAssignments.requestId,
        vehicleType: parkingAssignments.vehicleType,
        plate: parkingAssignments.plate,
        vehicleModel: parkingAssignments.vehicleModel,
        previousArea: parkingAssignments.previousArea,
        note: parkingAssignments.note,
      })
      .from(parkingAssignments)
      .innerJoin(parkingSpots, eq(parkingSpots.id, parkingAssignments.spotId))
      .innerJoin(parkingZones, eq(parkingZones.id, parkingSpots.zoneId))
      .where(
        and(
          eq(parkingAssignments.tenantId, tenantId),
          eq(parkingAssignments.siteId, siteId),
          eq(parkingAssignments.termYear, termYear),
          eq(parkingAssignments.rotationAction, "MANUAL"),
        ),
      );
    const reqRows = await executor
      .select()
      .from(parkingRequests)
      .where(
        and(
          eq(parkingRequests.tenantId, tenantId),
          eq(parkingRequests.siteId, siteId),
          eq(parkingRequests.termYear, termYear),
          inArray(parkingRequests.status, LIVE_REQUEST_STATUSES),
        ),
      );

    const activeSpots = spotRows
      .filter((s) => s.status === "ACTIVE")
      .map((s) => ({
        id: s.id,
        zoneType: s.zoneType as ParkingArea,
        spotNo: s.spotNo,
        spotType: s.spotType as SpotType,
        sortOrder: s.sortOrder,
      }));

    return computeParkingRotation({
      startUnitNo,
      outUnitNo,
      swapCount: params.swapCount,
      spots: activeSpots,
      units: unitRows,
      previousAssignments: prevRows.map((p) => ({
        ...p,
        area: p.area as ParkingArea,
      })),
      requests: reqRows.map((r) => ({
        id: r.id,
        unitId: r.unitId,
        vehicleType: r.vehicleType,
        plate: r.plate,
        vehicleModel: r.vehicleModel,
        currentArea: r.currentArea as "COVERED" | "OPEN" | "NONE",
        currentSpotId: r.currentSpotId,
        requestedArea: r.requestedArea as ParkingArea,
        requestDate: r.requestDate.toISOString(),
        priority: r.priority as "NORMAL" | "DISABLED",
      })),
      pinned: pinnedRows.map((p) => ({
        ...p,
        area: p.area as ParkingArea,
        previousArea: p.previousArea as ParkingArea | "NONE" | null,
      })),
    });
  }

  // POST /parking/rotation/preview
  app.post(
    "/parking/rotation/preview",
    { preHandler: [authenticate, requirePermission(Permission.SITE_READ)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const body = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          termYear: z.coerce.number().int().min(2000).max(2100),
          startUnitNo: z.string().trim().min(1).max(32),
          outUnitNo: z.string().trim().min(1).max(32).optional(),
          swapCount: z.coerce.number().int().min(0).max(999).nullable().default(null),
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);
      const result = await buildRotationPreview(db, {
        tenantId,
        siteId,
        termYear: body.termYear,
        startUnitNo: body.startUnitNo,
        outUnitNo: body.outUnitNo,
        swapCount: body.swapCount,
      });
      return { siteId, termYear: body.termYear, ...result };
    },
  );

  // POST /parking/rotation/apply — persists plan, assignments, and updates request statuses
  app.post(
    "/parking/rotation/apply",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const body = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          termYear: z.coerce.number().int().min(2000).max(2100),
          startUnitNo: z.string().trim().min(1).max(32),
          outUnitNo: z.string().trim().min(1).max(32).optional(),
          swapCount: z.coerce.number().int().min(0).max(999).nullable().default(null),
          title: z.string().trim().min(2).max(200).optional(),
          decisionNo: z.string().trim().max(32).optional(),
          decisionDate: DateInputSchema.optional(),
          note: z.string().max(1000).optional(),
          finalize: z.boolean().optional(),
          /** Kesinleşmiş planı yeniden dağıtmak için bilinçli onay. */
          reopen: z.boolean().default(false),
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);

      const { plan, preview } = await db.transaction(async (tx) => {
        await lockSiteParking(tx, siteId);
        const [existingPlan] = await tx
          .select()
          .from(parkingRotationPlans)
          .where(
            and(
              eq(parkingRotationPlans.siteId, siteId),
              eq(parkingRotationPlans.termYear, body.termYear),
            ),
          )
          .limit(1);
        if (existingPlan?.status === "FINALIZED" && !body.reopen) {
          throw new AppError(
            "PLAN_FINALIZED",
            `${body.termYear} dağıtımı kesinleşmiş. Değiştirmek için yeniden açmayı onaylayın.`,
            409,
          );
        }
        const preview = await buildRotationPreview(tx, {
          tenantId,
          siteId,
          termYear: body.termYear,
          startUnitNo: body.startUnitNo,
          outUnitNo: body.outUnitNo,
          swapCount: body.swapCount,
        });

        const title = body.title ?? `${body.termYear} Yılı Otopark Rotasyon Planı`;
        let savedPlan;
        if (existingPlan) {
          [savedPlan] = await tx
            .update(parkingRotationPlans)
            .set({
              title,
              startUnitNo: body.startUnitNo,
              outUnitNo: preview.outUnitNo,
              swapCount: body.swapCount,
              decisionNo: body.decisionNo ?? existingPlan.decisionNo,
              decisionDate: body.decisionDate ?? existingPlan.decisionDate,
              note: body.note ?? existingPlan.note,
              status: body.finalize ? "FINALIZED" : "DRAFT",
              finalizedAt: body.finalize ? new Date() : null,
            })
            .where(eq(parkingRotationPlans.id, existingPlan.id))
            .returning();
        } else {
          [savedPlan] = await tx
            .insert(parkingRotationPlans)
            .values({
              tenantId,
              siteId,
              termYear: body.termYear,
              title,
              startUnitNo: body.startUnitNo,
              outUnitNo: preview.outUnitNo,
              swapCount: body.swapCount,
              decisionNo: body.decisionNo ?? null,
              decisionDate: body.decisionDate ?? null,
              note: body.note ?? null,
              status: body.finalize ? "FINALIZED" : "DRAFT",
              finalizedAt: body.finalize ? new Date() : null,
              createdBy: request.authUser.id,
            })
            .returning();
        }

        // Elle yapılan tahsisler kalır; yalnızca dağıtımın kendi kayıtları yenilenir.
        await tx
          .delete(parkingAssignments)
          .where(
            and(
              eq(parkingAssignments.tenantId, tenantId),
              eq(parkingAssignments.siteId, siteId),
              eq(parkingAssignments.termYear, body.termYear),
              ne(parkingAssignments.rotationAction, "MANUAL"),
            ),
          );

        const planned = preview.assignments.filter((a) => a.rotationAction !== "MANUAL");
        if (planned.length > 0) {
          await tx.insert(parkingAssignments).values(
            planned.map((a) => ({
              tenantId,
              siteId,
              planId: savedPlan.id,
              termYear: body.termYear,
              spotId: a.spotId,
              unitId: a.unitId,
              requestId: a.requestId,
              vehicleType: a.vehicleType,
              plate: a.plate,
              vehicleModel: a.vehicleModel,
              previousArea: a.previousArea,
              rotationAction: a.rotationAction,
              status: "ACTIVE",
              note: a.note,
              createdBy: request.authUser.id,
            })),
          );
        }

        // Update request statuses
        for (const a of preview.assignments) {
          if (a.requestId) {
            const isWaitlistedFallback = preview.waitlist.some((w) => w.requestId === a.requestId);
            await tx
              .update(parkingRequests)
              .set({
                status: isWaitlistedFallback ? "WAITLIST" : "APPROVED",
                assignedSpotId: a.spotId,
              })
              .where(eq(parkingRequests.id, a.requestId));
          }
        }
        for (const w of preview.waitlist) {
          if (w.requestId && !preview.assignments.some((a) => a.requestId === w.requestId)) {
            await tx
              .update(parkingRequests)
              .set({ status: "WAITLIST", assignedSpotId: null })
              .where(eq(parkingRequests.id, w.requestId));
          }
        }

        return { plan: savedPlan, preview };
      });

      await writeAudit(db, {
        tenantId,
        siteId,
        userId: request.authUser.id,
        action: body.finalize ? "PARKING_ROTATION_FINALIZE" : "PARKING_ROTATION_APPLY",
        entityType: "parking_rotation_plan",
        entityId: plan.id,
        newData: {
          termYear: body.termYear,
          startUnitNo: body.startUnitNo,
          outUnitNo: preview.outUnitNo,
          swapCount: body.swapCount,
          summary: preview.summary,
        },
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
      });

      return { plan, ...preview };
    },
  );
}
