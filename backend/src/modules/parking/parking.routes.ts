import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../../db/client.js";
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

const ZoneTypeSchema = z.enum(["COVERED", "OPEN"]);
const SpotTypeSchema = z.enum(["STANDARD", "DISABLED", "EV", "MOTORCYCLE"]);
const SpotStatusSchema = z.enum(["ACTIVE", "MAINTENANCE", "RESERVED"]);
const VehicleTypeSchema = z.enum(["AUTOMOBILE", "SUV", "MOTORCYCLE", "ELECTRIC", "VAN"]);
const CurrentAreaSchema = z.enum(["COVERED", "OPEN", "NONE"]);
const PrioritySchema = z.enum(["NORMAL", "DISABLED"]);
const RequestStatusSchema = z.enum(["PENDING", "APPROVED", "WAITLIST", "REJECTED", "CANCELLED"]);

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

function normalizePlate(plate: string): string {
  return plate.trim().replace(/\s+/g, " ").toUpperCase();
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
        .returning();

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
      return reply.status(201).send({ createdCount: created.length, items: created });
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
        .returning();
      if (!updated) throw new AppError("SPOT_NOT_FOUND", "Park yeri bulunamadı.", 404);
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
      const [deleted] = await db
        .delete(parkingSpots)
        .where(and(eq(parkingSpots.id, id), eq(parkingSpots.tenantId, tenantId)))
        .returning();
      if (!deleted) throw new AppError("SPOT_NOT_FOUND", "Park yeri bulunamadı.", 404);
      return { ok: true, id: deleted.id };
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
          requestDate: z.string().min(4),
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

      const [created] = await db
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
          requestDate: new Date(body.requestDate),
          priority: body.priority,
          status: "PENDING",
          note: body.note ?? null,
          createdBy: request.authUser.id,
        })
        .returning();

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
          requestDate: z.string().min(4).optional(),
          priority: PrioritySchema.optional(),
          status: RequestStatusSchema.optional(),
          note: z.string().max(1000).nullable().optional(),
        })
        .parse(request.body);

      const [updated] = await db
        .update(parkingRequests)
        .set({
          ...(body.vehicleType !== undefined ? { vehicleType: body.vehicleType } : {}),
          ...(body.plate !== undefined ? { plate: normalizePlate(body.plate) } : {}),
          ...(body.vehicleModel !== undefined ? { vehicleModel: body.vehicleModel } : {}),
          ...(body.currentArea !== undefined ? { currentArea: body.currentArea } : {}),
          ...(body.requestedArea !== undefined ? { requestedArea: body.requestedArea } : {}),
          ...(body.requestDate !== undefined ? { requestDate: new Date(body.requestDate) } : {}),
          ...(body.priority !== undefined ? { priority: body.priority } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.note !== undefined ? { note: body.note } : {}),
        })
        .where(and(eq(parkingRequests.id, id), eq(parkingRequests.tenantId, tenantId)))
        .returning();
      if (!updated) throw new AppError("REQUEST_NOT_FOUND", "Otopark talebi bulunamadı.", 404);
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
      const [deleted] = await db
        .delete(parkingRequests)
        .where(and(eq(parkingRequests.id, id), eq(parkingRequests.tenantId, tenantId)))
        .returning();
      if (!deleted) throw new AppError("REQUEST_NOT_FOUND", "Otopark talebi bulunamadı.", 404);
      return { ok: true, id: deleted.id };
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
          decisionDate: z.string().optional(),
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
            decisionDate: body.decisionDate ? new Date(body.decisionDate) : existing.decisionDate,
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
          decisionDate: body.decisionDate ? new Date(body.decisionDate) : null,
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
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);

      const [existing] = await db
        .select()
        .from(parkingAssignments)
        .where(
          and(
            eq(parkingAssignments.siteId, siteId),
            eq(parkingAssignments.termYear, body.termYear),
            eq(parkingAssignments.spotId, body.spotId),
          ),
        )
        .limit(1);

      if (existing) {
        const [updated] = await db
          .update(parkingAssignments)
          .set({
            unitId: body.unitId,
            vehicleType: body.vehicleType,
            plate: body.plate ? normalizePlate(body.plate) : null,
            vehicleModel: body.vehicleModel ?? null,
            rotationAction: "MANUAL",
            status: "ACTIVE",
            note: body.note ?? null,
          })
          .where(eq(parkingAssignments.id, existing.id))
          .returning();
        return updated;
      }

      const [created] = await db
        .insert(parkingAssignments)
        .values({
          tenantId,
          siteId,
          termYear: body.termYear,
          spotId: body.spotId,
          unitId: body.unitId,
          vehicleType: body.vehicleType,
          plate: body.plate ? normalizePlate(body.plate) : null,
          vehicleModel: body.vehicleModel ?? null,
          rotationAction: "MANUAL",
          status: "ACTIVE",
          note: body.note ?? null,
          createdBy: request.authUser.id,
        })
        .returning();
      return created;
    },
  );

  // DELETE /parking/assignments/:id — release spot
  app.delete(
    "/parking/assignments/:id",
    { preHandler: [authenticate, requirePermission(Permission.SITE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      const [deleted] = await db
        .delete(parkingAssignments)
        .where(and(eq(parkingAssignments.id, id), eq(parkingAssignments.tenantId, tenantId)))
        .returning();
      if (!deleted) throw new AppError("ASSIGNMENT_NOT_FOUND", "Tahsis kaydı bulunamadı.", 404);
      return { ok: true, id: deleted.id };
    },
  );

  async function buildRotationPreview(params: {
    tenantId: number;
    siteId: number;
    termYear: number;
    startUnitNo: string;
  }) {
    const { tenantId, siteId, termYear, startUnitNo } = params;
    await ensureDefaultZones(tenantId, siteId);

    const [spotRows, unitRows, prevRows, reqRows] = await Promise.all([
      db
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
        .where(and(eq(parkingSpots.tenantId, tenantId), eq(parkingSpots.siteId, siteId))),
      db
        .select({ id: units.id, unitNo: units.unitNo })
        .from(units)
        .where(and(eq(units.tenantId, tenantId), eq(units.siteId, siteId))),
      db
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
        ),
      db
        .select()
        .from(parkingRequests)
        .where(
          and(
            eq(parkingRequests.tenantId, tenantId),
            eq(parkingRequests.siteId, siteId),
            eq(parkingRequests.termYear, termYear),
            inArray(parkingRequests.status, ["PENDING", "WAITLIST", "APPROVED"]),
          ),
        ),
    ]);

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
        requestedArea: r.requestedArea as ParkingArea,
        requestDate: r.requestDate.toISOString(),
        priority: r.priority as "NORMAL" | "DISABLED",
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
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);
      const result = await buildRotationPreview({
        tenantId,
        siteId,
        termYear: body.termYear,
        startUnitNo: body.startUnitNo,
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
          title: z.string().trim().min(2).max(200).optional(),
          decisionNo: z.string().trim().max(32).optional(),
          decisionDate: z.string().optional(),
          note: z.string().max(1000).optional(),
          finalize: z.boolean().optional(),
        })
        .parse(request.body);
      const siteId = await resolveSiteId(tenantId, request.activeSiteId ?? body.siteId);

      const preview = await buildRotationPreview({
        tenantId,
        siteId,
        termYear: body.termYear,
        startUnitNo: body.startUnitNo,
      });

      const plan = await db.transaction(async (tx) => {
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

        const title = body.title ?? `${body.termYear} Yılı Otopark Rotasyon Planı`;
        let savedPlan;
        if (existingPlan) {
          [savedPlan] = await tx
            .update(parkingRotationPlans)
            .set({
              title,
              startUnitNo: body.startUnitNo,
              decisionNo: body.decisionNo ?? existingPlan.decisionNo,
              decisionDate: body.decisionDate ? new Date(body.decisionDate) : existingPlan.decisionDate,
              note: body.note ?? existingPlan.note,
              status: body.finalize ? "FINALIZED" : existingPlan.status,
              finalizedAt: body.finalize ? new Date() : existingPlan.finalizedAt,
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
              decisionNo: body.decisionNo ?? null,
              decisionDate: body.decisionDate ? new Date(body.decisionDate) : null,
              note: body.note ?? null,
              status: body.finalize ? "FINALIZED" : "DRAFT",
              finalizedAt: body.finalize ? new Date() : null,
              createdBy: request.authUser.id,
            })
            .returning();
        }

        // Replace assignments for this term
        await tx
          .delete(parkingAssignments)
          .where(
            and(
              eq(parkingAssignments.tenantId, tenantId),
              eq(parkingAssignments.siteId, siteId),
              eq(parkingAssignments.termYear, body.termYear),
            ),
          );

        if (preview.assignments.length > 0) {
          await tx.insert(parkingAssignments).values(
            preview.assignments.map((a) => ({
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

        return savedPlan;
      });

      await writeAudit(db, {
        tenantId,
        siteId,
        userId: request.authUser.id,
        action: body.finalize ? "PARKING_ROTATION_FINALIZE" : "PARKING_ROTATION_APPLY",
        entityType: "parking_rotation_plan",
        entityId: plan.id,
        newData: { termYear: body.termYear, startUnitNo: body.startUnitNo, summary: preview.summary },
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
      });

      return { plan, ...preview };
    },
  );
}
