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
  /** Talep vermeden sıraya giren daire için null. */
  id: number | null;
  unitId: number;
  vehicleType: string;
  plate: string;
  vehicleModel: string | null;
  currentArea: "COVERED" | "OPEN" | "NONE";
  requestedArea: ParkingArea;
  requestDate: string; // ISO
  priority: "NORMAL" | "DISABLED";
};

/** Yöneticinin elle yaptığı tahsis; dağıtım bunlara dokunmaz. */
export type RotationPinned = {
  spotId: number;
  spotNo: string;
  area: ParkingArea;
  unitId: number;
  requestId: number | null;
  vehicleType: string;
  plate: string | null;
  vehicleModel: string | null;
  previousArea: "COVERED" | "OPEN" | "NONE" | null;
  note: string | null;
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
  /** Talep vermeden önceki yıldan gelen daire için null. */
  requestId: number | null;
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

/** Engelli, şarj ve motosiklet yerleri yalnızca uygun araca verilir. */
export function spotSuits(spotType: SpotType, vehicleType: string, priority: "NORMAL" | "DISABLED"): boolean {
  if (spotType === "DISABLED") return priority === "DISABLED";
  if (spotType === "EV") return vehicleType === "ELECTRIC";
  if (spotType === "MOTORCYCLE") return vehicleType === "MOTORCYCLE";
  return true;
}

export function computeParkingRotation(params: {
  startUnitNo: string;
  spots: RotationSpot[];
  units: RotationUnit[];
  previousAssignments: RotationPreviousAssignment[];
  requests: RotationRequest[];
  pinned?: RotationPinned[];
  /** Açıktaki daireler talep vermeden de kapalı sırasına girer. */
  includeOpenHolders?: boolean;
}): RotationPlanResult {
  const { startUnitNo, spots, units, previousAssignments, requests, pinned = [], includeOpenHolders = false } = params;
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const unitNoOf = (id: number) => unitMap.get(id)?.unitNo ?? String(id);
  const byRotation = (a: { unitId: number }, b: { unitId: number }) =>
    compareByRotation(unitNoOf(a.unitId), unitNoOf(b.unitId), startUnitNo);

  const coveredSpots = spots.filter((s) => s.zoneType === "COVERED").sort(compareSpots);
  const openSpots = spots.filter((s) => s.zoneType === "OPEN").sort(compareSpots);
  const pinnedSpotIds = new Set(pinned.map((p) => p.spotId));
  const free: Record<ParkingArea, Map<number, RotationSpot>> = {
    COVERED: new Map(coveredSpots.filter((s) => !pinnedSpotIds.has(s.id)).map((s) => [s.id, s])),
    OPEN: new Map(openSpots.filter((s) => !pinnedSpotIds.has(s.id)).map((s) => [s.id, s])),
  };

  const assignments: PlannedAssignment[] = pinned.map((p) => ({
    spotId: p.spotId,
    spotNo: p.spotNo,
    area: p.area,
    unitId: p.unitId,
    unitNo: unitNoOf(p.unitId),
    requestId: p.requestId,
    vehicleType: p.vehicleType,
    plate: p.plate,
    vehicleModel: p.vehicleModel,
    previousArea: p.previousArea ?? "NONE",
    rotationAction: "MANUAL" as const,
    note: p.note ?? "Elle tahsis",
  }));
  const waitlist: WaitlistedRequest[] = [];
  const assignedUnitIds = new Set(pinned.map((p) => p.unitId));

  // Dairenin asıl yeri tektir (kapalı öncelikli); kalanları ek araç yeridir
  const prevByUnit = new Map<number, RotationPreviousAssignment>();
  for (const prev of previousAssignments) {
    const existing = prevByUnit.get(prev.unitId);
    if (!existing || (existing.area !== "COVERED" && prev.area === "COVERED")) {
      prevByUnit.set(prev.unitId, prev);
    }
  }

  const extraPrev = previousAssignments.filter((p) => prevByUnit.get(p.unitId) !== p);
  /** Ek araç yerleri en sona kadar sahibine saklanır, gerekirse başkasına verilir. */
  const extraHolder = new Map(extraPrev.map((p) => [p.spotId, p.unitId]));

  // Engelli önceliği, ardından rotasyon sırası, aynı dairede en eski talep
  const sortedRequests = [...requests].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "DISABLED" ? -1 : 1;
    return byRotation(a, b) || a.requestDate.localeCompare(b.requestDate);
  });

  // Önce her daireye bir yer verilir; dairenin ilk talebi esas alınır.
  const reqByUnit = new Map<number, RotationRequest>();
  for (const req of sortedRequests) {
    if (!reqByUnit.has(req.unitId)) reqByUnit.set(req.unitId, req);
  }
  const unitsWithRequest = new Set(reqByUnit.keys());
  if (includeOpenHolders) {
    for (const prev of prevByUnit.values()) {
      if (prev.area !== "OPEN" || reqByUnit.has(prev.unitId)) continue;
      reqByUnit.set(prev.unitId, {
        id: null,
        unitId: prev.unitId,
        vehicleType: prev.vehicleType,
        plate: prev.plate ?? "",
        vehicleModel: prev.vehicleModel,
        currentArea: "OPEN",
        requestedArea: "COVERED",
        requestDate: "",
        priority: "NORMAL",
      });
    }
  }
  const mainRequests = [...reqByUnit.values()].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "DISABLED" ? -1 : 1;
    return byRotation(a, b);
  });

  /** Önceki yılın sahibi hâlâ yerleşmemişse o yer "tutulu" sayılır. */
  const holderOf = (spotId: number): RotationPreviousAssignment | undefined =>
    [...prevByUnit.values()].find((p) => p.spotId === spotId && !assignedUnitIds.has(p.unitId));

  const take = (
    area: ParkingArea,
    who: { unitId: number; vehicleType: string; priority: "NORMAL" | "DISABLED" },
    options: { own?: number | null; prefer?: number | null; allowHeld: boolean },
  ): RotationSpot | null => {
    const pool = free[area];
    const ownExtra = extraPrev.find((p) => p.unitId === who.unitId && pool.has(p.spotId))?.spotId;
    const own = pool.get(options.own ?? -1) ?? pool.get(ownExtra ?? -1);
    if (own) {
      pool.delete(own.id);
      return own;
    }
    const suitable = [...pool.values()].filter((s) => spotSuits(s.spotType, who.vehicleType, who.priority));
    // Önce araca özel yer, sonra standart
    const ordered = [
      ...suitable.filter((s) => s.spotType !== "STANDARD"),
      ...suitable.filter((s) => s.spotType === "STANDARD"),
    ];
    const isHeld = (s: RotationSpot) => {
      const holder = holderOf(s.id);
      return holder !== undefined && holder.unitId !== who.unitId;
    };
    const notHeld = ordered.filter((s) => !isHeld(s));
    const pick =
      notHeld.find((s) => s.id === options.prefer) ??
      notHeld.find((s) => !extraHolder.has(s.id)) ??
      notHeld[0] ??
      (options.allowHeld ? ordered[0] : undefined);
    if (!pick) return null;
    pool.delete(pick.id);
    return pick;
  };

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
      plate: p.request?.plate || p.prev?.plate || null,
      vehicleModel: p.request?.vehicleModel ?? p.prev?.vehicleModel ?? null,
      previousArea: p.prev?.area ?? p.request?.currentArea ?? "NONE",
      rotationAction: p.action,
      note: p.note,
    });
  };

  const putOnWaitlist = (
    unitId: number,
    request: RotationRequest | null,
    requestedArea: ParkingArea,
    reason: string,
  ) => {
    waitlist.push({
      requestId: request?.id ?? null,
      unitId,
      unitNo: unitNoOf(unitId),
      requestedArea,
      plate: request?.plate || prevByUnit.get(unitId)?.plate || "",
      reason,
    });
  };

  const profile = (unitId: number) => {
    const req = reqByUnit.get(unitId);
    return {
      unitId,
      vehicleType: req?.vehicleType ?? prevByUnit.get(unitId)?.vehicleType ?? "AUTOMOBILE",
      priority: req?.priority ?? ("NORMAL" as const),
    };
  };

  // 1) Engelli önceliği
  for (const req of mainRequests) {
    if (req.priority !== "DISABLED" || assignedUnitIds.has(req.unitId)) continue;
    const prev = prevByUnit.get(req.unitId);
    const spot = take(req.requestedArea, req, {
      own: prev?.area === req.requestedArea ? prev.spotId : null,
      allowHeld: true,
    });
    if (!spot) continue;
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

  // 2) Önceki yıl kapalıda olanlar: açık isteyenler çıkar, yeri kalmayanlar açığa geçer
  const toMoveOut: Array<{ prev: RotationPreviousAssignment; reason: string; swapSpotId?: number }> = [];
  let holders: RotationPreviousAssignment[] = [];
  for (const prev of [...prevByUnit.values()].filter((p) => p.area === "COVERED").sort(byRotation)) {
    if (assignedUnitIds.has(prev.unitId)) continue;
    if (reqByUnit.get(prev.unitId)?.requestedArea === "OPEN") {
      toMoveOut.push({ prev, reason: "Açık otopark talebi" });
    } else if (!free.COVERED.has(prev.spotId)) {
      const spot = take("COVERED", profile(prev.unitId), { allowHeld: false });
      if (spot) {
        assign({
          spot,
          unitId: prev.unitId,
          request: reqByUnit.get(prev.unitId) ?? null,
          prev,
          action: "KEPT",
          note: "Kapalıda devam, yer numarası değişti",
        });
      } else {
        toMoveOut.push({ prev, reason: "Önceki yeri kullanılamıyor" });
      }
    } else {
      holders.push(prev);
    }
  }
  const leaving = new Set(toMoveOut.map((m) => m.prev.unitId));

  // 3) Kapalı isteyenler: önce boş yer, yoksa başlangıç dairesinden itibaren sıradaki yer boşalır
  const incoming = mainRequests.filter(
    (req) =>
      !assignedUnitIds.has(req.unitId) &&
      req.requestedArea === "COVERED" &&
      prevByUnit.get(req.unitId)?.area !== "COVERED",
  );
  const heldByStaying = () => new Set(holders.map((h) => h.spotId));
  const notPlaced: RotationRequest[] = [];
  for (const req of incoming) {
    const prev = prevByUnit.get(req.unitId);
    const staying = heldByStaying();
    const suits = (s: RotationSpot) => spotSuits(s.spotType, req.vehicleType, req.priority);
    const empty = [...free.COVERED.values()].filter((s) => !staying.has(s.id) && suits(s));
    let spot: RotationSpot | undefined = empty.find((s) => s.spotType !== "STANDARD") ?? empty[0];
    if (!spot) {
      const out = holders.find((h) => suits(free.COVERED.get(h.spotId)!));
      if (out) {
        holders = holders.filter((h) => h !== out);
        leaving.add(out.unitId);
        toMoveOut.push({
          prev: out,
          reason: prev?.area === "OPEN"
            ? `Yıllık rotasyon, Daire ${unitNoOf(req.unitId)} ile değişti`
            : `Yıllık rotasyon (${startUnitNo} nolu daireden başlayan sıra)`,
          swapSpotId: prev?.area === "OPEN" ? prev.spotId : undefined,
        });
        spot = free.COVERED.get(out.spotId);
      }
    }
    if (!spot) {
      notPlaced.push(req);
      continue;
    }
    free.COVERED.delete(spot.id);
    assign({
      spot,
      unitId: req.unitId,
      request: req,
      prev,
      action: prev?.area === "OPEN" ? "MOVED_IN" : "NEW",
      note: prev?.area === "OPEN" ? "Açık → Kapalı rotasyon" : "Yeni kapalı tahsis",
    });
  }

  // 4) Rotasyona girmeyenler kapalıda aynı yerinde kalır
  for (const prev of holders) {
    const spot = free.COVERED.get(prev.spotId);
    if (!spot) continue;
    free.COVERED.delete(spot.id);
    assign({
      spot,
      unitId: prev.unitId,
      request: reqByUnit.get(prev.unitId) ?? null,
      prev,
      action: "KEPT",
      note: "Kapalıda devam",
    });
  }

  // 5) Kapalıda yer bulamayanlara açık yer, talepleri yedekte
  for (const req of notPlaced) {
    const prev = prevByUnit.get(req.unitId);
    const spot = take("OPEN", req, { own: prev?.area === "OPEN" ? prev.spotId : null, allowHeld: false });
    if (spot) {
      assign({
        spot,
        unitId: req.unitId,
        request: req,
        prev,
        action: prev?.area === "OPEN" ? "KEPT" : "NEW",
        note: "Kapalı dolu olduğu için açık tahsis edildi (yedekte)",
      });
    }
    putOnWaitlist(
      req.unitId,
      req,
      "COVERED",
      spot ? "Kapalıda uygun yer kalmadı, açık yer verildi" : "Kapalıda ve açıkta uygun yer kalmadı",
    );
  }

  // 6) Kapalıdan çıkanlar açığa
  for (const { prev, reason, swapSpotId } of toMoveOut) {
    const req = reqByUnit.get(prev.unitId) ?? null;
    const spot = take("OPEN", profile(prev.unitId), { prefer: swapSpotId, allowHeld: false });
    if (spot) {
      assign({ spot, unitId: prev.unitId, request: req, prev, action: "MOVED_OUT", note: reason });
      if (req?.requestedArea === "COVERED") {
        putOnWaitlist(prev.unitId, req, "COVERED", "Rotasyonla açığa alındı, kapalı talebi yedekte");
      }
      continue;
    }
    const fallback = take("COVERED", profile(prev.unitId), { own: prev.spotId, allowHeld: false });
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
      putOnWaitlist(prev.unitId, req, "OPEN", "Açık otoparkta uygun yer kalmadı");
    }
  }

  // 7) Açık talepleri ve talep vermeden açıkta kalanlar
  const openRequests = mainRequests.filter((r) => r.requestedArea === "OPEN" && !leaving.has(r.unitId));
  for (const req of openRequests) {
    if (assignedUnitIds.has(req.unitId)) continue;
    const prev = prevByUnit.get(req.unitId);
    const spot = take("OPEN", req, { own: prev?.area === "OPEN" ? prev.spotId : null, allowHeld: false });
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
      putOnWaitlist(req.unitId, req, "OPEN", "Açık otoparkta uygun yer kalmadı");
    }
  }
  for (const prev of [...prevByUnit.values()].filter((p) => p.area === "OPEN").sort(byRotation)) {
    if (assignedUnitIds.has(prev.unitId) || reqByUnit.has(prev.unitId)) continue;
    const spot = take("OPEN", profile(prev.unitId), { own: prev.spotId, allowHeld: true });
    if (spot) {
      assign({ spot, unitId: prev.unitId, request: null, prev, action: "KEPT", note: "Açıkta devam" });
    } else {
      putOnWaitlist(prev.unitId, null, "OPEN", "Önceki yeri kullanılamıyor, açıkta yer kalmadı");
    }
  }

  // 8) Ek araçlar: herkes bir yer aldıktan sonra artan yerlere sırayla yerleşir
  const usedRequestIds = new Set(
    [...assignments, ...waitlist].flatMap((x) => (x.requestId ? [x.requestId] : [])),
  );
  for (const req of sortedRequests) {
    if (req.id === null || usedRequestIds.has(req.id)) continue;
    const spot =
      take(req.requestedArea, req, { allowHeld: false }) ??
      (req.requestedArea === "COVERED" ? take("OPEN", req, { allowHeld: false }) : null);
    if (spot) {
      const own = extraPrev.find((p) => p.spotId === spot.id && p.unitId === req.unitId);
      assign({
        spot,
        unitId: req.unitId,
        request: req,
        prev: own,
        action: own ? "KEPT" : "NEW",
        note: "Dairenin ek aracı",
      });
    } else {
      putOnWaitlist(req.unitId, req, req.requestedArea, "Dairenin ek aracı için yer kalmadı");
    }
  }
  const countOf = (unitId: number) => assignments.filter((a) => a.unitId === unitId).length;
  const previousCount = new Map<number, number>();
  for (const p of previousAssignments) previousCount.set(p.unitId, (previousCount.get(p.unitId) ?? 0) + 1);
  for (const extra of [...extraPrev].sort(byRotation)) {
    // Asıl aracı yer bulamayan dairenin ek aracı öne geçmez; talep veren dairede talepler esastır.
    if (!assignedUnitIds.has(extra.unitId) || countOf(extra.unitId) >= previousCount.get(extra.unitId)!) continue;
    if (unitsWithRequest.has(extra.unitId)) {
      waitlist.push({
        requestId: null,
        unitId: extra.unitId,
        unitNo: unitNoOf(extra.unitId),
        requestedArea: extra.area,
        plate: extra.plate ?? "",
        reason: "Geçen yılki ek yeri için bu yıl talep yok",
      });
      continue;
    }
    const who = { unitId: extra.unitId, vehicleType: extra.vehicleType, priority: "NORMAL" as const };
    const spot = take(extra.area, who, { own: extra.spotId, allowHeld: false }) ?? take("OPEN", who, { allowHeld: false });
    if (spot) {
      assign({
        spot,
        unitId: extra.unitId,
        request: null,
        prev: extra,
        action: spot.zoneType === extra.area ? "KEPT" : "MOVED_OUT",
        note:
          spot.id === extra.spotId || spot.zoneType !== extra.area
            ? "Dairenin ek aracı"
            : "Dairenin ek aracı, yer numarası değişti",
      });
    } else {
      waitlist.push({
        requestId: null,
        unitId: extra.unitId,
        unitNo: unitNoOf(extra.unitId),
        requestedArea: extra.area,
        plate: extra.plate ?? "",
        reason: "Dairenin ek aracı için yer kalmadı",
      });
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
