export type SpotType = "STANDARD" | "DISABLED" | "EV" | "MOTORCYCLE";
export type SpotStatus = "ACTIVE" | "MAINTENANCE" | "RESERVED";
export type ZoneType = "COVERED" | "OPEN";
export type VehicleType = "AUTOMOBILE" | "SUV" | "MOTORCYCLE" | "ELECTRIC" | "VAN";
export type CurrentArea = "COVERED" | "OPEN" | "NONE";

export type ParkingSpot = {
  id: number;
  zoneId: number;
  spotNo: string;
  spotType: SpotType;
  status: SpotStatus;
  sortOrder: number;
  note: string | null;
};

export type ParkingZone = {
  id: number;
  code: string;
  name: string;
  zoneType: ZoneType;
  description: string | null;
  spots: ParkingSpot[];
};

export type ParkingRequestRow = {
  id: number;
  unitId: number;
  unitNo: string;
  blockName: string | null;
  termYear: number;
  vehicleType: VehicleType;
  plate: string;
  vehicleModel: string | null;
  currentArea: CurrentArea;
  currentSpotId: number | null;
  requestedArea: ZoneType;
  requestDate: string;
  priority: "NORMAL" | "DISABLED";
  status: string;
  assignedSpotId: number | null;
  note: string | null;
};

export type ParkingAssignmentRow = {
  id: number;
  spotId: number;
  spotNo: string;
  spotType: SpotType;
  zoneId: number;
  zoneName: string;
  zoneType: ZoneType;
  unitId: number;
  unitNo: string;
  blockName: string | null;
  vehicleType: VehicleType;
  plate: string | null;
  vehicleModel: string | null;
  previousArea: CurrentArea | null;
  rotationAction: string;
  note: string | null;
};

export type RotationPlan = {
  id: number;
  termYear: number;
  title: string;
  startUnitNo: string;
  outUnitNo: string | null;
  swapCount: number | null;
  decisionNo: string | null;
  decisionDate: string | null;
  status: "DRAFT" | "FINALIZED";
  note: string | null;
  finalizedAt: string | null;
};

export type RotationPreview = {
  startUnitNo: string;
  outUnitNo: string;
  assignments: Array<{
    spotId: number;
    spotNo: string;
    area: ZoneType;
    unitId: number;
    unitNo: string;
    requestId: number | null;
    vehicleType: string;
    plate: string | null;
    vehicleModel: string | null;
    previousArea: CurrentArea;
    rotationAction: string;
    note: string;
  }>;
  waitlist: Array<{
    requestId: number | null;
    unitId: number;
    unitNo: string;
    requestedArea: ZoneType;
    plate: string;
    reason: string;
  }>;
  released: Array<{ unitId: number; unitNo: string; spotId: number; spotNo: string; area: ZoneType }>;
  summary: {
    coveredTotal: number;
    coveredAssigned: number;
    openTotal: number;
    openAssigned: number;
    movedInCount: number;
    movedOutCount: number;
    keptCount: number;
    newCount: number;
    waitlistCount: number;
  };
};

export const AREA_LABELS: Record<string, string> = {
  COVERED: "Kapalı otopark",
  OPEN: "Açık otopark",
  NONE: "Yok",
};

export const SPOT_TYPE_LABELS: Record<SpotType, string> = {
  STANDARD: "Standart",
  DISABLED: "Engelli",
  EV: "Elektrikli şarj",
  MOTORCYCLE: "Motosiklet",
};

export const SPOT_STATUS_LABELS: Record<SpotStatus, string> = {
  ACTIVE: "Aktif",
  MAINTENANCE: "Bakımda",
  RESERVED: "Rezerve",
};

export const VEHICLE_LABELS: Record<string, string> = {
  AUTOMOBILE: "Otomobil",
  SUV: "SUV / Jeep",
  MOTORCYCLE: "Motosiklet",
  ELECTRIC: "Elektrikli araç",
  VAN: "Hafif ticari",
};

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  PENDING: "Beklemede",
  APPROVED: "Yer verildi",
  WAITLIST: "Yedekte",
  REJECTED: "Reddedildi",
  CANCELLED: "İptal",
};

export const ACTION_LABELS: Record<string, string> = {
  KEPT: "Aynı alanda",
  MOVED_IN: "Kapalıya geçti",
  MOVED_OUT: "Açığa geçti",
  NEW: "Yeni yer",
  MANUAL: "Elle verildi",
};

/** Elle taşınan araçta da asıl değişiklik görünsün. */
export function effectiveAction(row: { rotationAction: string; previousArea: string | null; area: ZoneType }): string {
  if (row.rotationAction !== "MANUAL" || !row.previousArea) return row.rotationAction;
  if (row.previousArea === "NONE") return "NEW";
  if (row.previousArea === row.area) return "KEPT";
  return row.area === "COVERED" ? "MOVED_IN" : "MOVED_OUT";
}
