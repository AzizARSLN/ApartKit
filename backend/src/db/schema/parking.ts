import {
  bigint,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sites, tenants, units } from "./core.js";

/** Otopark alanı: Kapalı (COVERED) veya Açık (OPEN). */
export const parkingZones = pgTable(
  "parking_zone",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    tenantId: bigint("tenant_id", { mode: "number" })
      .notNull()
      .references(() => tenants.id),
    siteId: bigint("site_id", { mode: "number" })
      .notNull()
      .references(() => sites.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    zoneType: varchar("zone_type", { length: 16 }).notNull(), // COVERED | OPEN
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ux_parking_zone_site_code").on(t.siteId, t.code),
    index("ix_parking_zone_tenant_site").on(t.tenantId, t.siteId),
  ],
);

/** Numaralandırılmış park yeri (ör. K-01, A-12). */
export const parkingSpots = pgTable(
  "parking_spot",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    tenantId: bigint("tenant_id", { mode: "number" })
      .notNull()
      .references(() => tenants.id),
    siteId: bigint("site_id", { mode: "number" })
      .notNull()
      .references(() => sites.id),
    zoneId: bigint("zone_id", { mode: "number" })
      .notNull()
      .references(() => parkingZones.id, { onDelete: "cascade" }),
    spotNo: varchar("spot_no", { length: 32 }).notNull(),
    spotType: varchar("spot_type", { length: 24 }).notNull().default("STANDARD"), // STANDARD | DISABLED | EV | MOTORCYCLE
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"), // ACTIVE | MAINTENANCE | RESERVED
    sortOrder: integer("sort_order").notNull().default(0),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ux_parking_spot_zone_no").on(t.zoneId, t.spotNo),
    index("ix_parking_spot_site").on(t.tenantId, t.siteId),
  ],
);

/** Yıllık otopark rotasyon / dağıtım planı. */
export const parkingRotationPlans = pgTable(
  "parking_rotation_plan",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    tenantId: bigint("tenant_id", { mode: "number" })
      .notNull()
      .references(() => tenants.id),
    siteId: bigint("site_id", { mode: "number" })
      .notNull()
      .references(() => sites.id),
    termYear: integer("term_year").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    startUnitNo: varchar("start_unit_no", { length: 32 }).notNull().default("1"),
    /** Dışarı çıkma sırasının ilk dairesi; boşsa start_unit_no. */
    outUnitNo: varchar("out_unit_no", { length: 32 }),
    /** Sırayla dışarı çıkan araç sayısı; boşsa kapalı isteyen herkes için. */
    swapCount: integer("swap_count"),
    decisionNo: varchar("decision_no", { length: 32 }),
    decisionDate: timestamp("decision_date", { withTimezone: true }),
    status: varchar("status", { length: 24 }).notNull().default("DRAFT"), // DRAFT | FINALIZED
    note: text("note"),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: bigint("created_by", { mode: "number" }),
  },
  (t) => [
    uniqueIndex("ux_parking_plan_site_year").on(t.siteId, t.termYear),
    index("ix_parking_plan_tenant_site").on(t.tenantId, t.siteId),
  ],
);

/** Daire bazlı otopark talep formu. */
export const parkingRequests = pgTable(
  "parking_request",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    tenantId: bigint("tenant_id", { mode: "number" })
      .notNull()
      .references(() => tenants.id),
    siteId: bigint("site_id", { mode: "number" })
      .notNull()
      .references(() => sites.id),
    unitId: bigint("unit_id", { mode: "number" })
      .notNull()
      .references(() => units.id),
    termYear: integer("term_year").notNull(),
    vehicleType: varchar("vehicle_type", { length: 24 }).notNull().default("AUTOMOBILE"), // AUTOMOBILE | SUV | MOTORCYCLE | ELECTRIC | VAN
    plate: varchar("plate", { length: 24 }).notNull(),
    vehicleModel: varchar("vehicle_model", { length: 120 }),
    currentArea: varchar("current_area", { length: 16 }).notNull().default("NONE"), // COVERED | OPEN | NONE
    currentSpotId: bigint("current_spot_id", { mode: "number" }).references(() => parkingSpots.id, {
      onDelete: "set null",
    }),
    requestedArea: varchar("requested_area", { length: 16 }).notNull(), // COVERED | OPEN
    requestDate: timestamp("request_date", { withTimezone: true }).notNull(),
    priority: varchar("priority", { length: 24 }).notNull().default("NORMAL"), // NORMAL | DISABLED
    status: varchar("status", { length: 24 }).notNull().default("PENDING"), // PENDING | APPROVED | WAITLIST | REJECTED | CANCELLED
    assignedSpotId: bigint("assigned_spot_id", { mode: "number" }).references(() => parkingSpots.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: bigint("created_by", { mode: "number" }),
  },
  (t) => [
    index("ix_parking_request_site_year").on(t.tenantId, t.siteId, t.termYear),
    index("ix_parking_request_unit").on(t.unitId),
    index("ix_parking_request_status").on(t.siteId, t.status),
  ],
);

/** Dönemlik aktif park yeri tahsisleri (dağıtım sonucu). */
export const parkingAssignments = pgTable(
  "parking_assignment",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    tenantId: bigint("tenant_id", { mode: "number" })
      .notNull()
      .references(() => tenants.id),
    siteId: bigint("site_id", { mode: "number" })
      .notNull()
      .references(() => sites.id),
    planId: bigint("plan_id", { mode: "number" }).references(() => parkingRotationPlans.id, {
      onDelete: "set null",
    }),
    termYear: integer("term_year").notNull(),
    spotId: bigint("spot_id", { mode: "number" })
      .notNull()
      .references(() => parkingSpots.id, { onDelete: "cascade" }),
    unitId: bigint("unit_id", { mode: "number" })
      .notNull()
      .references(() => units.id),
    requestId: bigint("request_id", { mode: "number" }).references(() => parkingRequests.id, {
      onDelete: "set null",
    }),
    vehicleType: varchar("vehicle_type", { length: 24 }).notNull().default("AUTOMOBILE"),
    plate: varchar("plate", { length: 24 }),
    vehicleModel: varchar("vehicle_model", { length: 120 }),
    previousArea: varchar("previous_area", { length: 16 }), // COVERED | OPEN | NONE
    rotationAction: varchar("rotation_action", { length: 24 }).notNull().default("MANUAL"), // KEPT | MOVED_IN | MOVED_OUT | NEW | MANUAL
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"), // ACTIVE | RELEASED
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: bigint("created_by", { mode: "number" }),
  },
  (t) => [
    uniqueIndex("ux_parking_assignment_site_year_spot").on(t.siteId, t.termYear, t.spotId),
    index("ix_parking_assignment_site_year").on(t.tenantId, t.siteId, t.termYear),
    index("ix_parking_assignment_unit").on(t.unitId),
  ],
);
