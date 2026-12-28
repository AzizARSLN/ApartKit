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
  /** Formda yazan bugünkü yer; önceki yıl kaydından önce gelir. */
  currentSpotId?: number | null;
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

/** Talep veren dairenin bu yıl istemediği eski yeri. */
export type ReleasedSpot = {
  unitId: number;
  unitNo: string;
  spotId: number;
  spotNo: string;
  area: ParkingArea;
};

export type RotationPlanResult = {
  startUnitNo: string;
  outUnitNo: string;
  assignments: PlannedAssignment[];
  waitlist: WaitlistedRequest[];
  released: ReleasedSpot[];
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

type OwnSpot = { spotId: number; area: ParkingArea };

/** Dağıtımın birimi: bir araç ve bugünkü yeri. */
type Car = {
  unitId: number;
  request: RotationRequest | null;
  prev: RotationPreviousAssignment | undefined;
  own: OwnSpot | null;
  was: ParkingArea | "NONE";
  wants: ParkingArea;
  vehicleType: string;
  priority: "NORMAL" | "DISABLED";
};

/** Dairenin taleplerini önceki yıl yerleriyle eşler: yer no, plaka, alan, sonra kalan yer. */
function matchPrevious(
  requests: RotationRequest[],
  previous: RotationPreviousAssignment[],
): { byRequest: Map<number, RotationPreviousAssignment>; rest: RotationPreviousAssignment[] } {
  const rest = [...previous];
  const byRequest = new Map<number, RotationPreviousAssignment>();
  const key = (plate: string | null) => (plate ?? "").replace(/\s+/g, "").toUpperCase();
  const pass = (fits: (r: RotationRequest, p: RotationPreviousAssignment) => boolean) => {
    for (const req of requests) {
      if (byRequest.has(req.id)) continue;
      const i = rest.findIndex((p) => fits(req, p));
      if (i >= 0) byRequest.set(req.id, rest.splice(i, 1)[0]!);
    }
  };
  pass((r, p) => r.currentSpotId === p.spotId);
  pass((r, p) => key(p.plate) !== "" && key(r.plate) === key(p.plate));
  pass((r, p) => !r.currentSpotId && r.currentArea === p.area);
  pass((r) => !r.currentSpotId && r.currentArea === "NONE");
  return { byRequest, rest };
}

/**
 * Yıllık dağıtım. Herkes bugünkü yerinde başlar; sonra
 *  1) açık isteyenler kapalıdan çıkar,
 *  2) boş kapalı yerler, açıkta olup kapalı isteyenlere `startUnitNo` dairesinden başlayarak verilir,
 *  3) boş yer kalmayınca `outUnitNo` dairesinden başlayarak en çok `swapCount` araç dışarı çıkar,
 *     yerine sıradaki girer; ikisi yer değiştirir.
 * Talep vermeyen daire yerinde kalır. Aynı daire ikinci kapalı yer için kimseyi dışarı çıkarmaz.
 */
export function computeParkingRotation(params: {
  startUnitNo: string;
  /** Dışarı çıkma sırasının ilk dairesi; verilmezse startUnitNo. */
  outUnitNo?: string;
  /** Kaç araç sırayla dışarı çıkar; null ise kapalı isteyen herkes için. */
  swapCount?: number | null;
  spots: RotationSpot[];
  units: RotationUnit[];
  previousAssignments: RotationPreviousAssignment[];
  requests: RotationRequest[];
  pinned?: RotationPinned[];
}): RotationPlanResult {
  const { startUnitNo, spots, units, previousAssignments, requests, pinned = [] } = params;
  const outUnitNo = params.outUnitNo ?? startUnitNo;
  const swapLimit = params.swapCount ?? Number.POSITIVE_INFINITY;
  const unitNos = new Map(units.map((u) => [u.id, u.unitNo]));
  const unitNoOf = (id: number) => unitNos.get(id) ?? String(id);
  const from = (start: string) => (a: { unitId: number }, b: { unitId: number }) =>
    compareByRotation(unitNoOf(a.unitId), unitNoOf(b.unitId), start);

  const spotById = new Map(spots.map((s) => [s.id, s]));
  const free = new Set(spots.map((s) => s.id));
  for (const p of pinned) free.delete(p.spotId);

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
  const released: ReleasedSpot[] = [];

  // Araç listesi: talep varsa talepler, yoksa önceki yılın kayıtları
  const cars: Car[] = [];
  const pinnedRequestIds = new Set(pinned.map((p) => p.requestId));
  const heldLastYear = new Set(previousAssignments.map((p) => p.spotId));
  const unitIds = new Set([...previousAssignments, ...requests].map((x) => x.unitId));
  for (const unitId of unitIds) {
    const previous = previousAssignments.filter((p) => p.unitId === unitId);
    const asked = requests
      .filter((r) => r.unitId === unitId)
      .sort((a, b) => a.requestDate.localeCompare(b.requestDate) || a.id - b.id);
    if (asked.length === 0) {
      const rest = [...previous];
      for (const pin of pinned.filter((p) => p.unitId === unitId)) {
        const same = rest.findIndex((p) => p.area === pin.previousArea);
        rest.splice(Math.max(0, same), 1);
      }
      for (const prev of rest) {
        cars.push({
          unitId, request: null, prev, own: prev, was: prev.area, wants: prev.area,
          vehicleType: prev.vehicleType, priority: "NORMAL",
        });
      }
      continue;
    }
    const { byRequest, rest } = matchPrevious(asked, previous);
    for (const request of asked) {
      if (pinnedRequestIds.has(request.id)) continue;
      const prev = byRequest.get(request.id);
      const written = request.currentSpotId ? spotById.get(request.currentSpotId) : undefined;
      const own: OwnSpot | null =
        prev ?? (written && !heldLastYear.has(written.id) ? { spotId: written.id, area: written.zoneType } : null);
      cars.push({
        unitId, request, prev, own, was: own?.area ?? request.currentArea, wants: request.requestedArea,
        vehicleType: request.vehicleType, priority: request.priority,
      });
    }
    const pinnedHere = new Set(pinned.map((p) => p.spotId));
    for (const p of rest) {
      const spot = spotById.get(p.spotId);
      if (spot && !pinnedHere.has(spot.id)) {
        released.push({ unitId, unitNo: unitNoOf(unitId), spotId: spot.id, spotNo: spot.spotNo, area: p.area });
      }
    }
  }
  // Aynı yeri iki araç sahiplenmesin
  const claimed = new Set<number>();
  for (const car of cars) {
    if (!car.own) continue;
    if (!free.has(car.own.spotId) || claimed.has(car.own.spotId)) car.own = null;
    else claimed.add(car.own.spotId);
  }

  const done = new Set<Car>();
  const place = (car: Car, spotId: number, action: RotationAction, note: string) => {
    const spot = spotById.get(spotId)!;
    free.delete(spotId);
    if (car.own) claimed.delete(car.own.spotId);
    done.add(car);
    assignments.push({
      spotId,
      spotNo: spot.spotNo,
      area: spot.zoneType,
      unitId: car.unitId,
      unitNo: unitNoOf(car.unitId),
      requestId: car.request?.id ?? null,
      vehicleType: car.vehicleType,
      plate: car.request?.plate || car.prev?.plate || null,
      vehicleModel: car.request?.vehicleModel ?? car.prev?.vehicleModel ?? null,
      previousArea: car.was,
      rotationAction: action,
      note,
    });
  };
  const wait = (car: Car, area: ParkingArea, reason: string) =>
    waitlist.push({
      requestId: car.request?.id ?? null,
      unitId: car.unitId,
      unitNo: unitNoOf(car.unitId),
      requestedArea: area,
      plate: car.request?.plate || car.prev?.plate || "",
      reason,
    });
  /** Sahibi olmayan uygun yer; araca özel yer önce gelir. */
  const vacant = (area: ParkingArea, car: Car): RotationSpot | undefined => {
    const fits = [...free]
      .filter((id) => !claimed.has(id))
      .map((id) => spotById.get(id)!)
      .filter((s) => s.zoneType === area && spotSuits(s.spotType, car.vehicleType, car.priority))
      .sort(compareSpots);
    return fits.find((s) => s.spotType !== "STANDARD") ?? fits[0];
  };
  const insideCount = (unitId: number) =>
    assignments.filter((a) => a.unitId === unitId && a.area === "COVERED").length +
    cars.filter((c) => c.unitId === unitId && !done.has(c) && c.wants === "COVERED" && c.own?.area === "COVERED").length;

  // 1) Açık isteyenler kapalıdan çıkar; açıkta yer yoksa girecek araçla yer değiştirmeyi bekler
  const leaving: Car[] = [];
  for (const car of cars.filter((c) => c.wants === "OPEN" && c.own?.area === "COVERED").sort(from(outUnitNo))) {
    const spot = vacant("OPEN", car);
    if (spot) place(car, spot.id, "MOVED_OUT", "Açık otopark talebi");
    else leaving.push(car);
  }

  // 2) Kapalıda olduğunu yazan ama yer numarası bilinmeyen araçlar boş kapalı yerlere
  const byTurn = (a: Car, b: Car) =>
    Number(b.priority === "DISABLED") - Number(a.priority === "DISABLED") ||
    from(startUnitNo)(a, b) ||
    (a.request?.requestDate ?? "").localeCompare(b.request?.requestDate ?? "") ||
    (a.request?.id ?? 0) - (b.request?.id ?? 0);
  const waitingInside = cars.filter((c) => c.wants === "COVERED" && !c.own && c.was === "COVERED").sort(byTurn);
  for (const car of waitingInside) {
    const spot = vacant("COVERED", car);
    if (spot) place(car, spot.id, "KEPT", car.prev ? "Kapalıda devam, yer numarası değişti" : "Kapalıda devam");
  }

  // 3) Kapalı isteyenler: önce her dairenin ilk aracı, sonra ek araçlar
  const queue = cars
    .filter((c) => !done.has(c) && c.wants === "COVERED" && c.own?.area !== "COVERED")
    .sort(byTurn);
  const nth = new Map<number, number>();
  const incoming = queue
    .map((car) => {
      const rank = nth.get(car.unitId) ?? insideCount(car.unitId);
      nth.set(car.unitId, rank + 1);
      return { car, rank };
    })
    .sort(
      (a, b) =>
        Number(b.car.priority === "DISABLED") - Number(a.car.priority === "DISABLED") ||
        a.rank - b.rank ||
        byTurn(a.car, b.car),
    );
  const enter = (car: Car, spotId: number) =>
    place(
      car,
      spotId,
      car.was === "OPEN" ? "MOVED_IN" : car.was === "COVERED" ? "KEPT" : "NEW",
      car.was === "OPEN" ? "Sırayla kapalıya girdi" : car.was === "COVERED" ? "Kapalıda devam" : "Yeni kapalı yer",
    );

  const outOrder = new Map<number, number>();
  const outQueue = cars
    .filter((c) => c.wants === "COVERED" && c.own?.area === "COVERED" && c.priority !== "DISABLED")
    .sort(from(outUnitNo))
    .map((car) => {
      const n = outOrder.get(car.unitId) ?? 0;
      outOrder.set(car.unitId, n + 1);
      return { car, n };
    })
    .sort((a, b) => a.n - b.n)
    .map((x) => x.car);
  const needsOpen = () => cars.filter((c) => !done.has(c) && !c.own && c.was === "OPEN" && c.wants === "OPEN").length;
  let swaps = 0;
  for (const { car, rank } of incoming) {
    const empty = vacant("COVERED", car);
    if (empty) {
      enter(car, empty.id);
      continue;
    }
    const suits = (out: Car) =>
      out.unitId !== car.unitId &&
      spotSuits(spotById.get(out.own!.spotId)!.spotType, car.vehicleType, car.priority);
    /** Çıkan araç girenin yerine, o olmazsa sahipsiz bir açık yere geçer. */
    const outside = (out: Car): number | undefined => {
      const seat = car.own && spotById.get(car.own.spotId);
      if (seat && spotSuits(seat.spotType, out.vehicleType, out.priority)) return seat.id;
      const spare = [...free].filter((id) => !claimed.has(id) && spotById.get(id)!.zoneType === "OPEN").length;
      return spare > needsOpen() ? vacant("OPEN", out)?.id : undefined;
    };
    let out = leaving.find((c) => suits(c) && outside(c) !== undefined);
    if (out) {
      leaving.splice(leaving.indexOf(out), 1);
    } else if (rank === 0 && (swaps < swapLimit || car.priority === "DISABLED")) {
      out = outQueue.find((c) => suits(c) && outside(c) !== undefined);
      if (out) {
        outQueue.splice(outQueue.indexOf(out), 1);
        if (car.priority !== "DISABLED") swaps += 1;
      }
    }
    if (!out) continue;
    const seat = out.own!.spotId;
    const target = outside(out)!;
    const asked = out.wants === "OPEN";
    enter(car, seat);
    place(
      out,
      target,
      "MOVED_OUT",
      asked ? "Açık otopark talebi" : `Sırayla açığa çıktı, yerine Daire ${unitNoOf(car.unitId)} girdi`,
    );
    if (!asked && out.request) wait(out, "COVERED", "Bu yıl sırayla açığa çıktı");
  }

  // 4) Kalanlar kendi yerinde
  for (const car of cars) {
    if (done.has(car) || !car.own) continue;
    if (car.own.area === "COVERED") {
      place(car, car.own.spotId, "KEPT", car.wants === "OPEN" ? "Açık dolu olduğu için kapalıda kaldı" : "Kapalıda devam");
      if (car.wants === "OPEN") wait(car, "OPEN", "Açık otoparkta uygun yer kalmadı");
    } else {
      place(car, car.own.spotId, "KEPT", "Açıkta devam");
      if (car.wants === "COVERED") wait(car, "COVERED", "Kapalıda yer kalmadı, açıkta sırasını bekliyor");
    }
  }

  // 5) Yeri olmayanlar artan açık yerlere: önce zaten açıkta duranlar, sonra dairenin ilk aracı
  const placesOf = (unitId: number) => assignments.filter((a) => a.unitId === unitId).length;
  const homeless = cars.filter((c) => !done.has(c));
  while (homeless.length > 0) {
    homeless.sort(
      (a, b) =>
        Number(b.priority === "DISABLED") - Number(a.priority === "DISABLED") ||
        Number(b.was === "OPEN" && b.wants === "OPEN") - Number(a.was === "OPEN" && a.wants === "OPEN") ||
        placesOf(a.unitId) - placesOf(b.unitId) ||
        byTurn(a, b),
    );
    const car = homeless.shift()!;
    const spot = vacant("OPEN", car);
    if (spot) {
      const action = car.was === "OPEN" ? "KEPT" : car.was === "COVERED" ? "MOVED_OUT" : "NEW";
      place(car, spot.id, action, car.was === "OPEN" ? "Açıkta devam" : "Yeni açık yer");
    }
    if (!spot) wait(car, car.wants, "Uygun boş yer kalmadı");
    else if (car.wants === "COVERED") wait(car, "COVERED", "Kapalıda yer kalmadı, açık yer verildi");
  }

  assignments.sort((a, b) => {
    if (a.area !== b.area) return a.area === "COVERED" ? -1 : 1;
    return a.spotNo.localeCompare(b.spotNo, "tr", { numeric: true });
  });
  // Bekleyenler seneye içeri girecekleri sırayla
  waitlist.sort((a, b) => from(startUnitNo)(a, b));
  const stillFree = released.filter((r) => !assignments.some((a) => a.spotId === r.spotId));
  const count = (fn: (a: PlannedAssignment) => boolean) => assignments.filter(fn).length;

  return {
    startUnitNo,
    outUnitNo,
    assignments,
    waitlist,
    released: stillFree,
    summary: {
      coveredTotal: spots.filter((s) => s.zoneType === "COVERED").length,
      coveredAssigned: count((a) => a.area === "COVERED"),
      openTotal: spots.filter((s) => s.zoneType === "OPEN").length,
      openAssigned: count((a) => a.area === "OPEN"),
      movedInCount: count((a) => a.rotationAction === "MOVED_IN"),
      movedOutCount: count((a) => a.rotationAction === "MOVED_OUT"),
      keptCount: count((a) => a.rotationAction === "KEPT"),
      newCount: count((a) => a.rotationAction === "NEW"),
      waitlistCount: waitlist.length,
    },
  };
}
