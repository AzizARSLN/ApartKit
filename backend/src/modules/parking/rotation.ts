export type ParkingArea = "COVERED" | "OPEN";
export type SpotType = "STANDARD" | "DISABLED" | "EV" | "MOTORCYCLE";
export type RotationAction = "KEPT" | "MOVED_IN" | "MOVED_OUT" | "NEW" | "MANUAL";

export type RotationSpot = {
  id: number;
  zoneType: ParkingArea;
  spotNo: string;
  spotType: SpotType;
  sortOrder: number;
};

export type RotationUnit = {
  id: number;
  unitNo: string;
};

export type RotationPreviousAssignment = {
  unitId: number;
  spotId: number;
  area: ParkingArea;
  plate: string | null;
  vehicleType: string;
  vehicleModel: string | null;
};

export type RotationRequest = {
  id: number;
  unitId: number;
  vehicleType: string;
  plate: string;
  vehicleModel: string | null;
  currentArea: "COVERED" | "OPEN" | "NONE";
  requestedArea: ParkingArea;
  requestDate: string; // ISO
  priority: "NORMAL" | "DISABLED";
};

export type PlannedAssignment = {
  spotId: number;
  spotNo: string;
  area: ParkingArea;
  unitId: number;
  unitNo: string;
  requestId: number | null;
  vehicleType: string;
  plate: string | null;
  vehicleModel: string | null;
  previousArea: "COVERED" | "OPEN" | "NONE";
  rotationAction: RotationAction;
  note: string;
};

export type WaitlistedRequest = {
  requestId: number;
  unitId: number;
  unitNo: string;
  requestedArea: ParkingArea;
  plate: string;
  reason: string;
};

export type RotationPlanResult = {
  startUnitNo: string;
  assignments: PlannedAssignment[];
  waitlist: WaitlistedRequest[];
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

function parseNumericPrefix(unitNo: string): number {
  const m = /\d+/.exec(unitNo.trim());
  return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER;
}

/**
 * Circular distance starting at startUnitNo.
 * Example: units [1..20], startUnitNo = "18" -> order [18,19,20,1,2,...,17].
 */
export function rotationDistance(unitNo: string, startUnitNo: string): [number, number, string] {
  const startNum = parseNumericPrefix(startUnitNo);
  const num = parseNumericPrefix(unitNo);
  const wrapped = num >= startNum ? 0 : 1;
  return [wrapped, num, unitNo];
}

export function compareByRotation(aUnitNo: string, bUnitNo: string, startUnitNo: string): number {
  const [wa, na, sa] = rotationDistance(aUnitNo, startUnitNo);
  const [wb, nb, sb] = rotationDistance(bUnitNo, startUnitNo);
  if (wa !== wb) return wa - wb;
  if (na !== nb) return na - nb;
  return sa.localeCompare(sb, "tr");
}

function compareSpots(a: RotationSpot, b: RotationSpot): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.spotNo.localeCompare(b.spotNo, "tr", { numeric: true });
}

export function computeParkingRotation(params: {
  startUnitNo: string;
  spots: RotationSpot[];
  units: RotationUnit[];
  previousAssignments: RotationPreviousAssignment[];
  requests: RotationRequest[];
}): RotationPlanResult {
  const { startUnitNo, spots, units, previousAssignments, requests } = params;
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const unitNoOf = (id: number) => unitMap.get(id)?.unitNo ?? String(id);

  const coveredSpots = spots.filter((s) => s.zoneType === "COVERED").sort(compareSpots);
  const openSpots = spots.filter((s) => s.zoneType === "OPEN").sort(compareSpots);
  const freeCovered = new Map(coveredSpots.map((s) => [s.id, s]));
  const freeOpen = new Map(openSpots.map((s) => [s.id, s]));

  const assignments: PlannedAssignment[] = [];
  const waitlist: WaitlistedRequest[] = [];
  const assignedUnitIds = new Set<number>();

  // Deduplicate previous assignment by unit (prefer COVERED if duplicate)
  const prevByUnit = new Map<number, RotationPreviousAssignment>();
  for (const prev of previousAssignments) {
    const existing = prevByUnit.get(prev.unitId);
    if (!existing || (existing.area !== "COVERED" && prev.area === "COVERED")) {
      prevByUnit.set(prev.unitId, prev);
    }
  }

  // Deduplicate requests by unit (latest priority: DISABLED > earliest date)
  const sortedRequests = [...requests].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "DISABLED" ? -1 : 1;
    const cmp = compareByRotation(unitNoOf(a.unitId), unitNoOf(b.unitId), startUnitNo);
    if (cmp !== 0) return cmp;
    return a.requestDate.localeCompare(b.requestDate);
  });

  const pickSpot = (
    pool: Map<number, RotationSpot>,
    preferredSpotId?: number | null,
    preferType?: SpotType,
  ): RotationSpot | null => {
    if (preferredSpotId && pool.has(preferredSpotId)) {
      const s = pool.get(preferredSpotId)!;
      pool.delete(s.id);
      return s;
    }
    if (preferType) {
      for (const s of pool.values()) {
        if (s.spotType === preferType) {
          pool.delete(s.id);
          return s;
        }
      }
    }
    const first = pool.values().next().value as RotationSpot | undefined;
    if (first) {
      pool.delete(first.id);
      return first;
    }
    return null;
  };

  // Helper to record assignment
  const assign = (p: {
    spot: RotationSpot;
    unitId: number;
    request: RotationRequest | null;
    prev: RotationPreviousAssignment | undefined;
    action: RotationAction;
    note: string;
  }) => {
    assignedUnitIds.add(p.unitId);
    assignments.push({
      spotId: p.spot.id,
      spotNo: p.spot.spotNo,
      area: p.spot.zoneType,
      unitId: p.unitId,
      unitNo: unitNoOf(p.unitId),
      requestId: p.request?.id ?? null,
      vehicleType: p.request?.vehicleType ?? p.prev?.vehicleType ?? "AUTOMOBILE",
      plate: p.request?.plate ?? p.prev?.plate ?? null,
      vehicleModel: p.request?.vehicleModel ?? p.prev?.vehicleModel ?? null,
      previousArea: p.prev?.area ?? p.request?.currentArea ?? "NONE",
      rotationAction: p.action,
      note: p.note,
    });
  };

  // 1) Accessibility / DISABLED priority first
  for (const req of sortedRequests) {
    if (req.priority !== "DISABLED" || assignedUnitIds.has(req.unitId)) continue;
    const prev = prevByUnit.get(req.unitId);
    const pool = req.requestedArea === "COVERED" ? freeCovered : freeOpen;
    const spot = pickSpot(pool, prev?.area === req.requestedArea ? prev.spotId : null, "DISABLED");
    if (spot) {
      const prevArea = prev?.area ?? req.currentArea;
      const action: RotationAction =
        prevArea === spot.zoneType
          ? "KEPT"
          : prevArea === "NONE"
            ? "NEW"
            : spot.zoneType === "COVERED"
              ? "MOVED_IN"
              : "MOVED_OUT";
      assign({ spot, unitId: req.unitId, request: req, prev, action, note: "Engelli önceliği" });
    }
  }

  // Request lookup by unit (non-assigned)
  const reqByUnit = new Map<number, RotationRequest>();
  for (const req of sortedRequests) {
    if (!assignedUnitIds.has(req.unitId) && !reqByUnit.has(req.unitId)) {
      reqByUnit.set(req.unitId, req);
    }
  }

  // Previous covered holders sorted circularly from startUnitNo
  const prevCoveredUnits = [...prevByUnit.values()]
    .filter((p) => p.area === "COVERED" && !assignedUnitIds.has(p.unitId))
    .sort((a, b) => compareByRotation(unitNoOf(a.unitId), unitNoOf(b.unitId), startUnitNo));

  // Units currently OUTSIDE/NONE requesting COVERED, sorted circularly from startUnitNo
  const incomingCoveredRequests = sortedRequests.filter(
    (req) =>
      !assignedUnitIds.has(req.unitId) &&
      req.requestedArea === "COVERED" &&
      prevByUnit.get(req.unitId)?.area !== "COVERED",
  );

  // 2) Previous covered holders who explicitly asked to move OPEN go out first
  const toMoveOut: Array<{ prev: RotationPreviousAssignment; reason: string }> = [];
  const remainingPrevCovered: RotationPreviousAssignment[] = [];

  for (const prev of prevCoveredUnits) {
    const req = reqByUnit.get(prev.unitId);
    if (req && req.requestedArea === "OPEN") {
      toMoveOut.push({ prev, reason: "Açık otopark talebi" });
    } else {
      remainingPrevCovered.push(prev);
    }
  }

  // Calculate how many covered spots must be freed for incoming requests.
  // freeCovered still holds spots occupied by previous covered holders (not yet assigned).
  const trulyEmptyCovered = Math.max(0, freeCovered.size - remainingPrevCovered.length);
  const needToRotateOut = Math.max(0, incomingCoveredRequests.length - trulyEmptyCovered);

  // Move out previous covered holders starting from startUnitNo
  const rotateOutSlice = remainingPrevCovered.slice(0, needToRotateOut);
  const keepCoveredSlice = remainingPrevCovered.slice(needToRotateOut);

  for (const prev of rotateOutSlice) {
    toMoveOut.push({ prev, reason: `Yıllık rotasyon (${startUnitNo} nolu daireden başlayan sıra)` });
  }

  // Free the covered spots? They are already in freeCovered (since we haven't removed them yet).
  // 3) Keep covered holders who are NOT rotating out
  for (const prev of keepCoveredSlice) {
    if (assignedUnitIds.has(prev.unitId)) continue;
    const req = reqByUnit.get(prev.unitId) ?? null;
    const spot = pickSpot(freeCovered, prev.spotId, req?.vehicleType === "ELECTRIC" ? "EV" : undefined);
    if (spot) {
      assign({ spot, unitId: prev.unitId, request: req, prev, action: "KEPT", note: "Kapalıda devam" });
    }
  }

  // 4) Move incoming covered requests INTO freed covered spots
  for (const req of incomingCoveredRequests) {
    if (assignedUnitIds.has(req.unitId)) continue;
    const prev = prevByUnit.get(req.unitId);
    const preferType: SpotType | undefined =
      req.vehicleType === "ELECTRIC" ? "EV" : req.vehicleType === "MOTORCYCLE" ? "MOTORCYCLE" : undefined;
    const spot = pickSpot(freeCovered, null, preferType);
    if (spot) {
      assign({
        spot,
        unitId: req.unitId,
        request: req,
        prev,
        action: prev?.area === "OPEN" ? "MOVED_IN" : "NEW",
        note: prev?.area === "OPEN" ? "Açık → Kapalı rotasyon" : "Yeni kapalı tahsis",
      });
    } else {
      // Fallback to OPEN if covered is full
      const openSpot = pickSpot(freeOpen, prev?.area === "OPEN" ? prev.spotId : null, preferType);
      if (openSpot) {
        assign({
          spot: openSpot,
          unitId: req.unitId,
          request: req,
          prev,
          action: prev?.area === "OPEN" ? "KEPT" : "NEW",
          note: "Kapalı dolu olduğu için açık tahsis edildi (yedekte)",
        });
        waitlist.push({
          requestId: req.id,
          unitId: req.unitId,
          unitNo: unitNoOf(req.unitId),
          requestedArea: "COVERED",
          plate: req.plate,
          reason: "Kapalı otopark kapasitesi dolu",
        });
      } else {
        waitlist.push({
          requestId: req.id,
          unitId: req.unitId,
          unitNo: unitNoOf(req.unitId),
          requestedArea: "COVERED",
          plate: req.plate,
          reason: "Kapalı ve açık otopark dolu",
        });
      }
    }
  }

  // 5) Assign rotated-out covered holders to OPEN spots
  for (const { prev, reason } of toMoveOut) {
    if (assignedUnitIds.has(prev.unitId)) continue;
    const req = reqByUnit.get(prev.unitId) ?? null;
    const spot = pickSpot(freeOpen);
    if (spot) {
      assign({ spot, unitId: prev.unitId, request: req, prev, action: "MOVED_OUT", note: reason });
    } else {
      // If open is completely full, put back in any leftover covered spot before waitlisting
      const fallback = pickSpot(freeCovered, prev.spotId);
      if (fallback) {
        assign({
          spot: fallback,
          unitId: prev.unitId,
          request: req,
          prev,
          action: "KEPT",
          note: "Açık dolu olduğu için kapalıda kaldı",
        });
      } else {
        waitlist.push({
          requestId: req?.id ?? 0,
          unitId: prev.unitId,
          unitNo: unitNoOf(prev.unitId),
          requestedArea: "OPEN",
          plate: req?.plate ?? prev.plate ?? "",
          reason: "Açık otopark kapasitesi dolu",
        });
      }
    }
  }

  // 6) Remaining pending OPEN requests
  for (const req of sortedRequests) {
    if (assignedUnitIds.has(req.unitId) || req.requestedArea !== "OPEN") continue;
    const prev = prevByUnit.get(req.unitId);
    const spot = pickSpot(freeOpen, prev?.area === "OPEN" ? prev.spotId : null);
    if (spot) {
      assign({
        spot,
        unitId: req.unitId,
        request: req,
        prev,
        action: prev?.area === "OPEN" ? "KEPT" : "NEW",
        note: prev?.area === "OPEN" ? "Açıkta devam" : "Yeni açık tahsis",
      });
    } else {
      waitlist.push({
        requestId: req.id,
        unitId: req.unitId,
        unitNo: unitNoOf(req.unitId),
        requestedArea: "OPEN",
        plate: req.plate,
        reason: "Açık otopark kapasitesi dolu",
      });
    }
  }

  // 7) Keep previous OPEN holders who didn't submit a new request and still have room
  const prevOpenUnits = [...prevByUnit.values()]
    .filter((p) => p.area === "OPEN" && !assignedUnitIds.has(p.unitId))
    .sort((a, b) => compareByRotation(unitNoOf(a.unitId), unitNoOf(b.unitId), startUnitNo));

  for (const prev of prevOpenUnits) {
    const spot = pickSpot(freeOpen, prev.spotId);
    if (spot) {
      assign({ spot, unitId: prev.unitId, request: null, prev, action: "KEPT", note: "Açıkta devam" });
    }
  }

  assignments.sort((a, b) => {
    if (a.area !== b.area) return a.area === "COVERED" ? -1 : 1;
    return a.spotNo.localeCompare(b.spotNo, "tr", { numeric: true });
  });

  const count = (fn: (a: PlannedAssignment) => boolean) => assignments.filter(fn).length;

  return {
    startUnitNo,
    assignments,
    waitlist,
    summary: {
      coveredTotal: coveredSpots.length,
      coveredAssigned: count((a) => a.area === "COVERED"),
      openTotal: openSpots.length,
      openAssigned: count((a) => a.area === "OPEN"),
      movedInCount: count((a) => a.rotationAction === "MOVED_IN"),
      movedOutCount: count((a) => a.rotationAction === "MOVED_OUT"),
      keptCount: count((a) => a.rotationAction === "KEPT"),
      newCount: count((a) => a.rotationAction === "NEW"),
      waitlistCount: waitlist.length,
    },
  };
}
