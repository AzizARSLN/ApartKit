import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Car, Plus, Printer, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { EmptyState, ErrorState, FormError, formatDateTr, LoadingRows, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { printHtmlDocument } from "../lib/printHtml";
import { useKurum, useSiteId } from "../lib/useSite";

type SpotType = "STANDARD" | "DISABLED" | "EV" | "MOTORCYCLE";
type SpotStatus = "ACTIVE" | "MAINTENANCE" | "RESERVED";
type ZoneType = "COVERED" | "OPEN";
type VehicleType = "AUTOMOBILE" | "SUV" | "MOTORCYCLE" | "ELECTRIC" | "VAN";
type CurrentArea = "COVERED" | "OPEN" | "NONE";

type ParkingSpot = {
  id: number;
  zoneId: number;
  spotNo: string;
  spotType: SpotType;
  status: SpotStatus;
  sortOrder: number;
  note: string | null;
};

type ParkingZone = {
  id: number;
  code: string;
  name: string;
  zoneType: ZoneType;
  description: string | null;
  spots: ParkingSpot[];
};

type UnitRow = {
  id: number;
  unitNo: string;
  blockName?: string | null;
};

type ParkingRequestRow = {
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

type ParkingAssignmentRow = {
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

type RotationPlan = {
  id: number;
  termYear: number;
  title: string;
  startUnitNo: string;
  decisionNo: string | null;
  decisionDate: string | null;
  status: "DRAFT" | "FINALIZED";
  note: string | null;
  finalizedAt: string | null;
};

type RotationPreview = {
  startUnitNo: string;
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
    requestId: number;
    unitId: number;
    unitNo: string;
    requestedArea: ZoneType;
    plate: string;
    reason: string;
  }>;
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

const AREA_LABELS: Record<string, string> = {
  COVERED: "Kapalı Otopark",
  OPEN: "Açık Otopark",
  NONE: "Yok",
};

const SPOT_TYPE_LABELS: Record<SpotType, string> = {
  STANDARD: "Standart",
  DISABLED: "Engelli",
  EV: "Elektrikli Şarj",
  MOTORCYCLE: "Motosiklet",
};

const SPOT_STATUS_LABELS: Record<SpotStatus, string> = {
  ACTIVE: "Aktif",
  MAINTENANCE: "Bakımda",
  RESERVED: "Rezerve",
};

const VEHICLE_LABELS: Record<string, string> = {
  AUTOMOBILE: "Otomobil",
  SUV: "SUV / Jeep",
  MOTORCYCLE: "Motosiklet",
  ELECTRIC: "Elektrikli Araç",
  VAN: "Hafif Ticari",
};

const REQUEST_STATUS_LABELS: Record<string, string> = {
  PENDING: "Beklemede",
  APPROVED: "Tahsis Edildi",
  WAITLIST: "Yedek Liste",
  REJECTED: "Reddedildi",
  CANCELLED: "İptal",
};

const ACTION_LABELS: Record<string, string> = {
  KEPT: "Devam",
  MOVED_IN: "Açık → Kapalı",
  MOVED_OUT: "Kapalı → Açık",
  NEW: "Yeni Tahsis",
  MANUAL: "Manuel",
};

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildRequestFormHtml(kurumName: string, req: ParkingRequestRow) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Otopark Tahsis Talep Formu</title>
<style>
  body { font-family: Arial, sans-serif; color: #111; margin: 36px; line-height: 1.5; }
  h1 { font-size: 18px; text-align: center; margin-bottom: 4px; text-transform: uppercase; }
  h2 { font-size: 14px; text-align: center; margin-top: 0; font-weight: normal; color: #444; }
  table { width: 100%; border-collapse: collapse; margin: 20px 0; }
  th, td { border: 1px solid #333; padding: 8px 10px; text-align: left; font-size: 13px; }
  th { width: 34%; background: #f3f4f6; }
  .sign { margin-top: 54px; display: flex; justify-content: space-between; font-size: 13px; }
  .sign div { width: 42%; text-align: center; }
  .line { border-top: 1px solid #333; margin-top: 42px; padding-top: 6px; }
</style></head><body>
  <h1>${escapeHtml(kurumName)} YÖNETİCİLİĞİNE</h1>
  <h2>Otopark Yeri Tahsis Talep Formu (${req.termYear} Dönemi)</h2>
  <p>Yönetiminiz bünyesinde yürütülen 634 sayılı Kat Mülkiyeti Kanunu ve yıllık otopark rotasyon esasları kapsamında, aşağıda bilgileri yer alan aracıma otopark yeri tahsis edilmesini talep ediyorum.</p>
  <table>
    <tr><th>Daire No</th><td>${escapeHtml(req.blockName ? `${req.blockName} - ` : "")}Daire ${escapeHtml(req.unitNo)}</td></tr>
    <tr><th>Talep Tarihi</th><td>${escapeHtml(formatDateTr(req.requestDate))}</td></tr>
    <tr><th>Araç Türü</th><td>${escapeHtml(VEHICLE_LABELS[req.vehicleType] ?? req.vehicleType)}</td></tr>
    <tr><th>Araç Plakası</th><td><strong>${escapeHtml(req.plate)}</strong></td></tr>
    <tr><th>Marka / Model</th><td>${escapeHtml(req.vehicleModel ?? "—")}</td></tr>
    <tr><th>Mevcut Otopark Durumu</th><td>${escapeHtml(AREA_LABELS[req.currentArea] ?? req.currentArea)}</td></tr>
    <tr><th>Talep Edilen Otopark</th><td><strong>${escapeHtml(AREA_LABELS[req.requestedArea] ?? req.requestedArea)}</strong></td></tr>
    <tr><th>Öncelik Durumu</th><td>${req.priority === "DISABLED" ? "Engelli Araç Önceliği" : "Normal"}</td></tr>
    <tr><th>Açıklama / Not</th><td>${escapeHtml(req.note ?? "—")}</td></tr>
  </table>
  <p><strong>Ekler:</strong> [ ] Araç Ruhsat Fotokopisi &nbsp;&nbsp; [ ] Tapu / Kira Kontratı &nbsp;&nbsp; [ ] Engelli Kartı (varsa)</p>
  <p style="font-size:12px;color:#333;">Tahsis edilen park yeri yalnızca belirtilen plakalı araç için geçerlidir, devredilemez ve dönem sonunda rotasyona tabidir.</p>
  <div class="sign">
    <div><div class="line">Talep Eden (Ad Soyad / İmza)</div></div>
    <div><div class="line">Site Yönetimi (Teslim Alan / İmza)</div></div>
  </div>
</body></html>`;
}

function buildRotationMinutesHtml(params: {
  kurumName: string;
  termYear: number;
  startUnitNo: string;
  decisionNo?: string | null;
  decisionDate?: string | null;
  rows: Array<{
    spotNo: string;
    area: ZoneType;
    unitNo: string;
    plate: string | null;
    vehicleType: string;
    previousArea: string | null;
    rotationAction: string;
    note: string | null;
  }>;
}) {
  const { kurumName, termYear, startUnitNo, decisionNo, decisionDate, rows } = params;
  const bodyRows = rows
    .map(
      (r, idx) => `<tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(r.spotNo)}</strong></td>
        <td>${escapeHtml(AREA_LABELS[r.area] ?? r.area)}</td>
        <td>Daire ${escapeHtml(r.unitNo)}</td>
        <td>${escapeHtml(r.plate ?? "—")}</td>
        <td>${escapeHtml(VEHICLE_LABELS[r.vehicleType] ?? r.vehicleType)}</td>
        <td>${escapeHtml(AREA_LABELS[r.previousArea ?? "NONE"] ?? "—")}</td>
        <td>${escapeHtml(ACTION_LABELS[r.rotationAction] ?? r.rotationAction)}</td>
        <td>${escapeHtml(r.note ?? "")}</td>
      </tr>`,
    )
    .join("");

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${termYear} Otopark Rotasyon Tutanağı</title>
<style>
  @page { size: A4 landscape; margin: 14mm; }
  body { font-family: Arial, sans-serif; color: #111; font-size: 11px; line-height: 1.4; }
  h1 { font-size: 16px; text-align: center; margin: 0 0 4px; text-transform: uppercase; }
  .sub { text-align: center; color: #444; margin-bottom: 14px; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  th, td { border: 1px solid #333; padding: 5px 6px; text-align: left; }
  th { background: #eef1f5; font-weight: bold; }
  .signs { margin-top: 36px; display: flex; justify-content: space-between; text-align: center; }
  .signs div { width: 28%; }
  .line { border-top: 1px solid #333; margin-top: 38px; padding-top: 4px; }
</style></head><body>
  <h1>${escapeHtml(kurumName)} — ${termYear} YILI OTOPARK ROTASYON VE TAHSİS TUTANAĞI</h1>
  <div class="sub">
    Başlangıç Daire No: <strong>${escapeHtml(startUnitNo)}</strong>
    ${decisionNo ? ` &nbsp;|&nbsp; Karar No: <strong>${escapeHtml(decisionNo)}</strong>` : ""}
    ${decisionDate ? ` &nbsp;|&nbsp; Karar Tarihi: <strong>${escapeHtml(formatDateTr(decisionDate))}</strong>` : ""}
    &nbsp;|&nbsp; Düzenlenme Tarihi: <strong>${escapeHtml(new Date().toLocaleDateString("tr-TR"))}</strong>
  </div>
  <p>634 sayılı Kat Mülkiyeti Kanunu ve site yönetim planı uyarınca, kapalı ve açık otopark alanlarının adil ve dönüşümlü kullanımını sağlamak amacıyla ${escapeHtml(startUnitNo)} nolu daireden başlayarak yıllık rotasyon ve talep değerlendirmesi yapılmış; oluşan yerleşim tablosu aşağıda imza altına alınmıştır.</p>
  <table>
    <thead><tr>
      <th>#</th><th>Park Yeri</th><th>Alan</th><th>Daire</th><th>Plaka</th><th>Araç Türü</th><th>Önceki Yer</th><th>İşlem</th><th>Açıklama</th>
    </tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <p style="margin-top:10px;">Tahsis edilen park yerleri yalnızca belirtilen plakalı araçlar için geçerlidir, devredilemez, kiralanamaz ve dönem sonunda yeniden rotasyona tabi tutulur.</p>
  <div class="signs">
    <div><div class="line">Yönetici<br>Ad Soyad / İmza</div></div>
    <div><div class="line">Denetçi<br>Ad Soyad / İmza</div></div>
    <div><div class="line">Divan / Üye<br>Ad Soyad / İmza</div></div>
  </div>
</body></html>`;
}

export function ParkingPage() {
  const siteId = useSiteId();
  const kurumQuery = useKurum();
  const qc = useQueryClient();
  const currentYear = new Date().getFullYear();

  const [tab, setTab] = useState<"layout" | "requests" | "rotation">("layout");
  const [termYear, setTermYear] = useState(currentYear);
  const [startUnitNo, setStartUnitNo] = useState("18");
  const [decisionNo, setDecisionNo] = useState("");
  const [decisionDate, setDecisionDate] = useState("");
  const [preview, setPreview] = useState<RotationPreview | null>(null);

  // Bulk spot creation state
  const [bulkZoneId, setBulkZoneId] = useState<string>("");
  const [bulkPrefix, setBulkPrefix] = useState("K-");
  const [bulkStart, setBulkStart] = useState("1");
  const [bulkCount, setBulkCount] = useState("10");
  const [bulkType, setBulkType] = useState<SpotType>("STANDARD");

  // Manual assignment state
  const [selectedSpot, setSelectedSpot] = useState<ParkingSpot | null>(null);
  const [manualUnitId, setManualUnitId] = useState("");
  const [manualPlate, setManualPlate] = useState("");
  const [manualVehicleType, setManualVehicleType] = useState<VehicleType>("AUTOMOBILE");

  // Request form state
  const [reqUnitId, setReqUnitId] = useState("");
  const [reqVehicleType, setReqVehicleType] = useState<VehicleType>("AUTOMOBILE");
  const [reqPlate, setReqPlate] = useState("");
  const [reqModel, setReqModel] = useState("");
  const [reqCurrentArea, setReqCurrentArea] = useState<CurrentArea>("NONE");
  const [reqRequestedArea, setReqRequestedArea] = useState<ZoneType>("COVERED");
  const [reqDate, setReqDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reqPriority, setReqPriority] = useState<"NORMAL" | "DISABLED">("NORMAL");
  const [reqNote, setReqNote] = useState("");

  const zonesQuery = useQuery({
    queryKey: ["parking-zones", siteId],
    enabled: !!siteId,
    queryFn: () => api<{ siteId: number; items: ParkingZone[] }>(`/parking/zones?siteId=${siteId}`),
  });

  const unitsQuery = useQuery({
    queryKey: ["units-simple", siteId],
    enabled: !!siteId,
    queryFn: () => api<{ items: UnitRow[] }>(`/sites/${siteId}/units?pageSize=200`),
  });

  const assignmentsQuery = useQuery({
    queryKey: ["parking-assignments", siteId, termYear],
    enabled: !!siteId,
    queryFn: () =>
      api<{ items: ParkingAssignmentRow[] }>(`/parking/assignments?siteId=${siteId}&year=${termYear}`),
  });

  const requestsQuery = useQuery({
    queryKey: ["parking-requests", siteId, termYear],
    enabled: !!siteId,
    queryFn: () =>
      api<{ items: ParkingRequestRow[] }>(`/parking/requests?siteId=${siteId}&year=${termYear}`),
  });

  const plansQuery = useQuery({
    queryKey: ["parking-plans", siteId],
    enabled: !!siteId,
    queryFn: () => api<{ items: RotationPlan[] }>(`/parking/plans?siteId=${siteId}`),
  });

  const zones = zonesQuery.data?.items ?? [];
  const unitsList = unitsQuery.data?.items ?? [];
  const assignments = assignmentsQuery.data?.items ?? [];
  const requestsList = requestsQuery.data?.items ?? [];
  const activePlan = plansQuery.data?.items.find((p) => p.termYear === termYear) ?? null;

  const assignmentBySpotId = useMemo(() => {
    const map = new Map<number, ParkingAssignmentRow>();
    for (const a of assignments) map.set(a.spotId, a);
    return map;
  }, [assignments]);

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["parking-zones"] }),
      qc.invalidateQueries({ queryKey: ["parking-assignments"] }),
      qc.invalidateQueries({ queryKey: ["parking-requests"] }),
      qc.invalidateQueries({ queryKey: ["parking-plans"] }),
    ]);
  };

  const bulkAddSpots = useMutation({
    mutationFn: () => {
      const targetZoneId = Number(bulkZoneId || zones[0]?.id);
      if (!targetZoneId) throw new Error("Otopark alanı seçin.");
      return api("/parking/spots/bulk", {
        method: "POST",
        body: JSON.stringify({
          zoneId: targetZoneId,
          prefix: bulkPrefix,
          startNo: Number(bulkStart),
          count: Number(bulkCount),
          padDigits: 2,
          spotType: bulkType,
        }),
      });
    },
    onSuccess: refreshAll,
  });

  const deleteSpot = useMutation({
    mutationFn: (id: number) => api(`/parking/spots/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setSelectedSpot(null);
      return refreshAll();
    },
  });

  const manualAssign = useMutation({
    mutationFn: () => {
      if (!selectedSpot) throw new Error("Park yeri seçilmedi.");
      if (!manualUnitId) throw new Error("Daire seçin.");
      return api("/parking/assignments/manual", {
        method: "POST",
        body: JSON.stringify({
          siteId,
          termYear,
          spotId: selectedSpot.id,
          unitId: Number(manualUnitId),
          vehicleType: manualVehicleType,
          plate: manualPlate.trim() || undefined,
        }),
      });
    },
    onSuccess: () => {
      setSelectedSpot(null);
      setManualUnitId("");
      setManualPlate("");
      return refreshAll();
    },
  });

  const releaseSpot = useMutation({
    mutationFn: (assignmentId: number) =>
      api(`/parking/assignments/${assignmentId}`, { method: "DELETE" }),
    onSuccess: () => {
      setSelectedSpot(null);
      return refreshAll();
    },
  });

  const createRequest = useMutation({
    mutationFn: () =>
      api("/parking/requests", {
        method: "POST",
        body: JSON.stringify({
          siteId,
          unitId: Number(reqUnitId),
          termYear,
          vehicleType: reqVehicleType,
          plate: reqPlate.trim(),
          vehicleModel: reqModel.trim() || undefined,
          currentArea: reqCurrentArea,
          requestedArea: reqRequestedArea,
          requestDate: reqDate,
          priority: reqPriority,
          note: reqNote.trim() || undefined,
        }),
      }),
    onSuccess: () => {
      setReqPlate("");
      setReqModel("");
      setReqNote("");
      return refreshAll();
    },
  });

  const deleteRequest = useMutation({
    mutationFn: (id: number) => api(`/parking/requests/${id}`, { method: "DELETE" }),
    onSuccess: refreshAll,
  });

  const previewRotation = useMutation({
    mutationFn: () =>
      api<RotationPreview>("/parking/rotation/preview", {
        method: "POST",
        body: JSON.stringify({ siteId, termYear, startUnitNo: startUnitNo.trim() || "1" }),
      }),
    onSuccess: (data) => setPreview(data),
  });

  const applyRotation = useMutation({
    mutationFn: (finalize: boolean) =>
      api("/parking/rotation/apply", {
        method: "POST",
        body: JSON.stringify({
          siteId,
          termYear,
          startUnitNo: startUnitNo.trim() || "1",
          decisionNo: decisionNo.trim() || undefined,
          decisionDate: decisionDate || undefined,
          finalize,
        }),
      }),
    onSuccess: async () => {
      setPreview(null);
      await refreshAll();
    },
  });

  const handleBulkSubmit = (e: FormEvent) => {
    e.preventDefault();
    bulkAddSpots.mutate();
  };

  const handleRequestSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!reqUnitId || !reqPlate.trim()) return;
    createRequest.mutate();
  };

  const kurumName = kurumQuery.data?.name ?? "ApartKit Site";

  const printMinutes = () => {
    const rows = preview
      ? preview.assignments.map((a) => ({
          spotNo: a.spotNo,
          area: a.area,
          unitNo: a.unitNo,
          plate: a.plate,
          vehicleType: a.vehicleType,
          previousArea: a.previousArea,
          rotationAction: a.rotationAction,
          note: a.note,
        }))
      : assignments.map((a) => ({
          spotNo: a.spotNo,
          area: a.zoneType,
          unitNo: a.unitNo,
          plate: a.plate,
          vehicleType: a.vehicleType,
          previousArea: a.previousArea,
          rotationAction: a.rotationAction,
          note: a.note,
        }));
    const html = buildRotationMinutesHtml({
      kurumName,
      termYear,
      startUnitNo: activePlan?.startUnitNo ?? startUnitNo,
      decisionNo: decisionNo || activePlan?.decisionNo,
      decisionDate: decisionDate || activePlan?.decisionDate,
      rows,
    });
    printHtmlDocument(html, `otopark-tutanak-${termYear}`);
  };

  return (
    <div className="page">
      <PageHeader
        title="Otopark Planlama"
        description="Kapalı ve açık otopark alanlarını numaralandırın, daire taleplerini toplayın, yıllık rotasyonu çalıştırıp resmi tutanak yazdırın."
        actions={
          <div className="flex items-center gap-2">
            <label className="text-sm muted flex items-center gap-1.5">
              Dönem
              <input
                type="number"
                className="input w-24"
                value={termYear}
                onChange={(e) => {
                  setTermYear(Number(e.target.value) || currentYear);
                  setPreview(null);
                }}
              />
            </label>
            <button className="btn btn-ghost" type="button" onClick={printMinutes}>
              <Printer size={16} /> Tutanak Yazdır
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 rise">
        <button
          type="button"
          className={`btn ${tab === "layout" ? "" : "btn-ghost"}`}
          onClick={() => setTab("layout")}
        >
          Yerleşim ve Alanlar
        </button>
        <button
          type="button"
          className={`btn ${tab === "requests" ? "" : "btn-ghost"}`}
          onClick={() => setTab("requests")}
        >
          Talep Formu ({requestsList.length})
        </button>
        <button
          type="button"
          className={`btn ${tab === "rotation" ? "" : "btn-ghost"}`}
          onClick={() => setTab("rotation")}
        >
          Yıllık Rotasyon ve Dağıtım
        </button>
      </div>

      {zonesQuery.isError ? <ErrorState error={zonesQuery.error} onRetry={() => zonesQuery.refetch()} /> : null}

      {tab === "layout" ? (
        <div className="space-y-4">
          <section className="surface p-4 space-y-3 rise">
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Plus size={16} /> Toplu Park Yeri Oluştur
            </h2>
            <form onSubmit={handleBulkSubmit} className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
              <label className="text-xs muted space-y-1">
                <span>Otopark Alanı</span>
                <select
                  className="input"
                  value={bulkZoneId || String(zones[0]?.id ?? "")}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBulkZoneId(id);
                    const z = zones.find((item) => String(item.id) === id);
                    if (z) setBulkPrefix(z.zoneType === "COVERED" ? "K-" : "A-");
                  }}
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs muted space-y-1">
                <span>Ön Ek</span>
                <input className="input" value={bulkPrefix} onChange={(e) => setBulkPrefix(e.target.value)} />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Başlangıç No</span>
                <input className="input" type="number" min={1} value={bulkStart} onChange={(e) => setBulkStart(e.target.value)} />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Adet</span>
                <input className="input" type="number" min={1} max={200} value={bulkCount} onChange={(e) => setBulkCount(e.target.value)} />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Tür</span>
                <select className="input" value={bulkType} onChange={(e) => setBulkType(e.target.value as SpotType)}>
                  {Object.entries(SPOT_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn" type="submit" disabled={bulkAddSpots.isPending || zones.length === 0}>
                Oluştur
              </button>
            </form>
            <FormError error={bulkAddSpots.error} />
          </section>

          {zonesQuery.isLoading ? (
            <LoadingRows rows={4} />
          ) : (
            zones.map((zone) => {
              const occupied = zone.spots.filter((s) => assignmentBySpotId.has(s.id)).length;
              return (
                <section key={zone.id} className="surface p-4 space-y-3 rise">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-base">{zone.name}</h2>
                      <p className="muted text-xs">
                        Toplam {zone.spots.length} yer • Dolu: {occupied} • Boş: {zone.spots.length - occupied}
                      </p>
                    </div>
                  </div>
                  {zone.spots.length === 0 ? (
                    <EmptyState
                      title="Henüz park yeri tanımlanmadı"
                      hint="Yukarıdaki formdan bu alana toplu park yeri numarası ekleyin (ör. K-01..K-20)."
                    />
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
                      {zone.spots.map((spot) => {
                        const a = assignmentBySpotId.get(spot.id);
                        const isSelected = selectedSpot?.id === spot.id;
                        return (
                          <button
                            key={spot.id}
                            type="button"
                            onClick={() => {
                              setSelectedSpot(spot);
                              setManualUnitId(a ? String(a.unitId) : "");
                              setManualPlate(a?.plate ?? "");
                              setManualVehicleType(a?.vehicleType ?? "AUTOMOBILE");
                            }}
                            className={`text-left rounded-lg border p-2.5 transition ${
                              isSelected
                                ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30"
                                : a
                                  ? "border-[var(--accent)]/40 bg-[var(--accent)]/10"
                                  : spot.status !== "ACTIVE"
                                    ? "border-[var(--danger)]/40 bg-[var(--danger)]/10"
                                    : "border-[var(--line)] hover:border-[var(--accent)]/60"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-sm">{spot.spotNo}</span>
                              {a ? <Car size={13} className="text-[var(--accent)]" /> : null}
                            </div>
                            <div className="text-[11px] muted mt-0.5">{SPOT_TYPE_LABELS[spot.spotType]}</div>
                            {a ? (
                              <div className="mt-1.5 text-xs">
                                <div className="font-medium">Daire {a.unitNo}</div>
                                <div className="muted text-[11px] truncate">{a.plate ?? "Plaka yok"}</div>
                              </div>
                            ) : (
                              <div className="mt-1.5 text-[11px] muted">
                                {spot.status === "ACTIVE" ? "Boş" : SPOT_STATUS_LABELS[spot.status]}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })
          )}

          {selectedSpot ? (
            <section className="surface p-4 space-y-3 rise">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">
                  Park Yeri: {selectedSpot.spotNo} ({SPOT_TYPE_LABELS[selectedSpot.spotType]})
                </h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedSpot(null)}
                >
                  Kapat
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
                <label className="text-xs muted space-y-1">
                  <span>Daire</span>
                  <select className="input" value={manualUnitId} onChange={(e) => setManualUnitId(e.target.value)}>
                    <option value="">Daire seçin...</option>
                    {unitsList.map((u) => (
                      <option key={u.id} value={u.id}>
                        Daire {u.unitNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs muted space-y-1">
                  <span>Plaka</span>
                  <input
                    className="input"
                    placeholder="34 ABC 123"
                    value={manualPlate}
                    onChange={(e) => setManualPlate(e.target.value)}
                  />
                </label>
                <label className="text-xs muted space-y-1">
                  <span>Araç Türü</span>
                  <select
                    className="input"
                    value={manualVehicleType}
                    onChange={(e) => setManualVehicleType(e.target.value as VehicleType)}
                  >
                    {Object.entries(VEHICLE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex gap-2">
                  <button
                    className="btn flex-1"
                    type="button"
                    disabled={!manualUnitId || manualAssign.isPending}
                    onClick={() => manualAssign.mutate()}
                  >
                    Ata / Güncelle
                  </button>
                  {assignmentBySpotId.has(selectedSpot.id) ? (
                    <button
                      className="btn btn-ghost"
                      type="button"
                      onClick={() => releaseSpot.mutate(assignmentBySpotId.get(selectedSpot.id)!.id)}
                    >
                      Boşalt
                    </button>
                  ) : null}
                  <button
                    className="btn btn-ghost text-[var(--danger)]"
                    type="button"
                    aria-label="Park yerini sil"
                    onClick={() => deleteSpot.mutate(selectedSpot.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
              <FormError error={manualAssign.error || deleteSpot.error} />
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "requests" ? (
        <div className="space-y-4">
          <section className="surface p-4 space-y-3 rise">
            <h2 className="font-semibold text-base">Yeni Otopark Talep Formu ({termYear})</h2>
            <form onSubmit={handleRequestSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <label className="text-xs muted space-y-1">
                <span>Daire *</span>
                <select className="input" required value={reqUnitId} onChange={(e) => setReqUnitId(e.target.value)}>
                  <option value="">Daire seçin...</option>
                  {unitsList.map((u) => (
                    <option key={u.id} value={u.id}>
                      Daire {u.unitNo}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs muted space-y-1">
                <span>Araç Türü</span>
                <select
                  className="input"
                  value={reqVehicleType}
                  onChange={(e) => setReqVehicleType(e.target.value as VehicleType)}
                >
                  {Object.entries(VEHICLE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs muted space-y-1">
                <span>Araç Plakası *</span>
                <input
                  className="input"
                  required
                  placeholder="34 ABC 123"
                  value={reqPlate}
                  onChange={(e) => setReqPlate(e.target.value)}
                />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Marka / Model</span>
                <input
                  className="input"
                  placeholder="Toyota Corolla"
                  value={reqModel}
                  onChange={(e) => setReqModel(e.target.value)}
                />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Mevcut Yer</span>
                <select
                  className="input"
                  value={reqCurrentArea}
                  onChange={(e) => setReqCurrentArea(e.target.value as CurrentArea)}
                >
                  <option value="NONE">Yok</option>
                  <option value="COVERED">Kapalı Otopark</option>
                  <option value="OPEN">Açık Otopark</option>
                </select>
              </label>
              <label className="text-xs muted space-y-1">
                <span>Talep Edilen Otopark</span>
                <select
                  className="input"
                  value={reqRequestedArea}
                  onChange={(e) => setReqRequestedArea(e.target.value as ZoneType)}
                >
                  <option value="COVERED">Kapalı Otopark</option>
                  <option value="OPEN">Açık Otopark</option>
                </select>
              </label>
              <label className="text-xs muted space-y-1">
                <span>Talep Tarihi</span>
                <input className="input" type="date" required value={reqDate} onChange={(e) => setReqDate(e.target.value)} />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Öncelik</span>
                <select
                  className="input"
                  value={reqPriority}
                  onChange={(e) => setReqPriority(e.target.value as "NORMAL" | "DISABLED")}
                >
                  <option value="NORMAL">Normal</option>
                  <option value="DISABLED">Engelli Önceliği</option>
                </select>
              </label>
              <label className="text-xs muted space-y-1 md:col-span-3">
                <span>Açıklama / Not</span>
                <input className="input" placeholder="Opsiyonel not..." value={reqNote} onChange={(e) => setReqNote(e.target.value)} />
              </label>
              <div className="flex items-end">
                <button className="btn w-full" type="submit" disabled={createRequest.isPending || !reqUnitId || !reqPlate.trim()}>
                  Talebi Kaydet
                </button>
              </div>
            </form>
            <FormError error={createRequest.error} />
          </section>

          <section className="surface overflow-x-auto rise">
            {requestsQuery.isLoading ? (
              <LoadingRows rows={4} />
            ) : requestsList.length === 0 ? (
              <EmptyState title="Bu dönem için talep yok" hint="Yukarıdaki formdan otopark talebi ekleyin." />
            ) : (
              <table className="table w-full text-sm">
                <thead>
                  <tr>
                    <th>Daire</th>
                    <th>Plaka</th>
                    <th>Araç Türü</th>
                    <th>Mevcut Yer</th>
                    <th>Talep Edilen</th>
                    <th>Talep Tarihi</th>
                    <th>Durum</th>
                    <th className="text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {requestsList.map((r) => (
                    <tr key={r.id}>
                      <td className="font-medium">Daire {r.unitNo}</td>
                      <td>{r.plate}</td>
                      <td>{VEHICLE_LABELS[r.vehicleType] ?? r.vehicleType}</td>
                      <td>{AREA_LABELS[r.currentArea] ?? r.currentArea}</td>
                      <td>{AREA_LABELS[r.requestedArea] ?? r.requestedArea}</td>
                      <td>{formatDateTr(r.requestDate)}</td>
                      <td>{REQUEST_STATUS_LABELS[r.status] ?? r.status}</td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          className="btn btn-ghost btn-sm mr-1"
                          type="button"
                          onClick={() =>
                            printHtmlDocument(buildRequestFormHtml(kurumName, r), `otopark-talep-daire-${r.unitNo}`)
                          }
                        >
                          <Printer size={14} /> Form
                        </button>
                        <button
                          className="btn btn-ghost btn-sm text-[var(--danger)]"
                          type="button"
                          onClick={() => deleteRequest.mutate(r.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      ) : null}

      {tab === "rotation" ? (
        <div className="space-y-4">
          <section className="surface p-4 space-y-3 rise">
            <h2 className="font-semibold text-base">Yıllık Rotasyon Parametreleri ({termYear})</h2>
            <p className="muted text-sm">
              Bir önceki yıl ({termYear - 1}) kapalı otoparkta olan daireler, belirttiğiniz başlangıç daire numarasından
              itibaren sırayla açık otoparka alınır; kapalı talep eden açık/boşta daireler ise sırayla içeri yerleştirilir.
              Engelli önceliği olan talepler ilk sırada karşılanır.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <label className="text-xs muted space-y-1">
                <span>Başlangıç Daire No</span>
                <input
                  className="input"
                  placeholder="18"
                  value={startUnitNo}
                  onChange={(e) => setStartUnitNo(e.target.value)}
                />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Genel Kurul Karar No</span>
                <input
                  className="input"
                  placeholder="2026/12"
                  value={decisionNo}
                  onChange={(e) => setDecisionNo(e.target.value)}
                />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Karar Tarihi</span>
                <input
                  className="input"
                  type="date"
                  value={decisionDate}
                  onChange={(e) => setDecisionDate(e.target.value)}
                />
              </label>
              <button
                className="btn"
                type="button"
                disabled={previewRotation.isPending}
                onClick={() => previewRotation.mutate()}
              >
                <RefreshCw size={15} /> Dağıtımı Önizle
              </button>
            </div>
            <FormError error={previewRotation.error || applyRotation.error} />
          </section>

          {preview ? (
            <section className="surface p-4 space-y-3 rise">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Önizleme Sonucu (Başlangıç: Daire {preview.startUnitNo})</h3>
                  <p className="muted text-xs">
                    Kapalı: {preview.summary.coveredAssigned}/{preview.summary.coveredTotal} • Açık:{" "}
                    {preview.summary.openAssigned}/{preview.summary.openTotal} • İçeri Alınan:{" "}
                    {preview.summary.movedInCount} • Dışarı Alınan: {preview.summary.movedOutCount} • Yedek:{" "}
                    {preview.summary.waitlistCount}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn btn-ghost"
                    type="button"
                    disabled={applyRotation.isPending}
                    onClick={() => applyRotation.mutate(false)}
                  >
                    Taslak Uygula
                  </button>
                  <button
                    className="btn"
                    type="button"
                    disabled={applyRotation.isPending}
                    onClick={() => applyRotation.mutate(true)}
                  >
                    Kesinleştir ve Kaydet
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="table w-full text-sm">
                  <thead>
                    <tr>
                      <th>Park Yeri</th>
                      <th>Alan</th>
                      <th>Daire</th>
                      <th>Plaka</th>
                      <th>Önceki Yer</th>
                      <th>İşlem</th>
                      <th>Açıklama</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.assignments.map((a) => (
                      <tr key={a.spotId}>
                        <td className="font-medium">{a.spotNo}</td>
                        <td>{AREA_LABELS[a.area]}</td>
                        <td>Daire {a.unitNo}</td>
                        <td>{a.plate ?? "—"}</td>
                        <td>{AREA_LABELS[a.previousArea] ?? "—"}</td>
                        <td>{ACTION_LABELS[a.rotationAction] ?? a.rotationAction}</td>
                        <td className="muted text-xs">{a.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          <section className="surface p-4 space-y-2 rise">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">
                {termYear} Kayıtlı Dağıtım Listesi{" "}
                {activePlan ? (
                  <span className="muted text-xs font-normal ml-2">
                    ({activePlan.status === "FINALIZED" ? "Kesinleşti" : "Taslak"} • Başlangıç: Daire{" "}
                    {activePlan.startUnitNo})
                  </span>
                ) : null}
              </h3>
              <button className="btn btn-ghost btn-sm" type="button" onClick={printMinutes} disabled={assignments.length === 0 && !preview}>
                <Printer size={14} /> Resmi Tutanak Yazdır
              </button>
            </div>
            {assignments.length === 0 ? (
              <EmptyState
                title="Bu dönem için kayıtlı dağıtım yok"
                hint="Talep girip yukarıdan 'Dağıtımı Önizle' ve 'Kesinleştir ve Kaydet' adımlarını uygulayın."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="table w-full text-sm">
                  <thead>
                    <tr>
                      <th>Park Yeri</th>
                      <th>Alan</th>
                      <th>Daire</th>
                      <th>Plaka</th>
                      <th>Araç Türü</th>
                      <th>Önceki Yer</th>
                      <th>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignments.map((a) => (
                      <tr key={a.id}>
                        <td className="font-medium">{a.spotNo}</td>
                        <td>{AREA_LABELS[a.zoneType]}</td>
                        <td>Daire {a.unitNo}</td>
                        <td>{a.plate ?? "—"}</td>
                        <td>{VEHICLE_LABELS[a.vehicleType] ?? a.vehicleType}</td>
                        <td>{AREA_LABELS[a.previousArea ?? "NONE"] ?? "—"}</td>
                        <td>{ACTION_LABELS[a.rotationAction] ?? a.rotationAction}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
