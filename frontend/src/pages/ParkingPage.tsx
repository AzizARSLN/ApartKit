import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Notice } from "../components/Drawer";
import { ErrorState, LoadingRows, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { unitLabel, useUnits } from "../lib/units";
import { useKurum } from "../lib/useSite";
import { LotPlan } from "./parking/LotPlan";
import { RequestsTab } from "./parking/RequestsTab";
import { RotationTab } from "./parking/RotationTab";
import { AddSpots, SpotDrawer } from "./parking/SpotDrawer";
import type { ParkingAssignmentRow, ParkingRequestRow, ParkingZone, RotationPlan } from "./parking/types";

type Tab = "layout" | "requests" | "rotation";

/** Sekmenin adresteki karşılığı: ?sekme=talepler */
const TAB_PARAMS: Record<string, Tab> = { talepler: "requests", dagitim: "rotation" };

export function ParkingPage() {
  const kurum = useKurum();
  const siteId = kurum.data?.siteId ?? undefined;
  const thisYear = new Date().getFullYear();
  const [params, setParams] = useSearchParams();
  const tab = TAB_PARAMS[params.get("sekme") ?? ""] ?? "layout";
  const setTab = (next: Tab) => {
    const key = Object.keys(TAB_PARAMS).find((k) => TAB_PARAMS[k] === next);
    setParams(key ? { sekme: key } : {}, { replace: true });
  };
  const [termYear, setTermYear] = useState(thisYear);
  const [search, setSearch] = useState("");
  const [spotId, setSpotId] = useState<number | null>(null);
  const [addZoneId, setAddZoneId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);

  const enabled = !!siteId;
  const zones = useQuery({
    queryKey: ["parking-zones", siteId],
    enabled,
    queryFn: () => api<{ items: ParkingZone[] }>(`/parking/zones?siteId=${siteId}`),
  });
  const assignments = useQuery({
    queryKey: ["parking-assignments", siteId, termYear],
    enabled,
    queryFn: () =>
      api<{ items: ParkingAssignmentRow[] }>(`/parking/assignments?siteId=${siteId}&year=${termYear}`),
  });
  const requests = useQuery({
    queryKey: ["parking-requests", siteId, termYear],
    enabled,
    queryFn: () => api<{ items: ParkingRequestRow[] }>(`/parking/requests?siteId=${siteId}&year=${termYear}`),
  });
  const plans = useQuery({
    queryKey: ["parking-plans", siteId],
    enabled,
    queryFn: () => api<{ items: RotationPlan[] }>(`/parking/plans?siteId=${siteId}`),
  });
  const units = useUnits(siteId);

  const queries = [kurum, zones, assignments, requests, plans, units];
  const failed = queries.find((q) => q.isError);
  const ready = !!(siteId && zones.data && assignments.data && requests.data && plans.data && units.data);

  const zoneList = zones.data?.items ?? [];
  const assigned = useMemo(() => assignments.data?.items ?? [], [assignments.data]);
  const bySpot = useMemo(() => new Map(assigned.map((a) => [a.spotId, a])), [assigned]);
  const requestList = requests.data?.items ?? [];
  const waiting = requestList.filter((r) => r.status === "PENDING" || r.status === "WAITLIST").length;
  const plan = plans.data?.items.find((p) => p.termYear === termYear) ?? null;

  const matches = useMemo(() => {
    const key = (s: string) => s.toLocaleLowerCase("tr").replace(/\s+/g, "");
    const q = key(search);
    if (!q) return null;
    const found = new Set<number>();
    for (const zone of zones.data?.items ?? []) {
      for (const spot of zone.spots) {
        const a = bySpot.get(spot.id);
        if (
          key(spot.spotNo).includes(q) ||
          (a && (key(a.unitNo) === q || key(unitLabel(a)).endsWith(q) || key(a.plate ?? "").includes(q)))
        ) {
          found.add(spot.id);
        }
      }
    }
    return found;
  }, [search, zones.data, bySpot]);

  const zoneOf = zoneList.find((z) => z.spots.some((s) => s.id === spotId));
  const spot = zoneOf?.spots.find((s) => s.id === spotId);
  const addZone = zoneList.find((z) => z.id === addZoneId);

  const changeYear = (year: number) => {
    setTermYear(year);
    setSpotId(null);
  };
  const tabs: Array<[Tab, string, number | null]> = [
    ["layout", "Yerleşim", null],
    ["requests", "Talepler", requests.data ? requestList.length : null],
    ["rotation", "Yıllık dağıtım", null],
  ];

  return (
    <div className="page">
      <PageHeader
        title="Otopark"
        actions={
          <div className="year-step" role="group" aria-label="Yıl">
            <button
              className="btn btn-ghost btn-icon"
              type="button"
              aria-label="Önceki yıl"
              disabled={termYear <= 2000}
              onClick={() => changeYear(termYear - 1)}
            >
              <ChevronLeft size={17} aria-hidden />
            </button>
            <strong aria-live="polite">{termYear}</strong>
            <button
              className="btn btn-ghost btn-icon"
              type="button"
              aria-label="Sonraki yıl"
              disabled={termYear >= thisYear + 5}
              onClick={() => changeYear(termYear + 1)}
            >
              <ChevronRight size={17} aria-hidden />
            </button>
          </div>
        }
      />
      <Notice text={notice} onClose={clearNotice} />

      <div className="tabs is-page" role="group" aria-label="Otopark bölümleri">
        {tabs.map(([key, label, count]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label} {count !== null ? <span className="count">{count}</span> : null}
          </button>
        ))}
      </div>

      {failed ? (
        <ErrorState error={failed.error} onRetry={() => queries.forEach((q) => q.isError && void q.refetch())} />
      ) : !ready ? (
        <LoadingRows rows={6} />
      ) : (
        <>
          {tab === "layout" ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">
                  {waiting > 0 ? (
                    <button className="link" type="button" onClick={() => setTab("requests")}>
                      {waiting} talep yer bekliyor
                    </button>
                  ) : (
                    <span className="muted">Yer bekleyen talep yok</span>
                  )}
                </p>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  {matches ? (
                    <span className="muted text-sm whitespace-nowrap" role="status">
                      {matches.size ? `${matches.size} yer bulundu` : "Eşleşme yok"}
                    </span>
                  ) : null}
                  <input
                    className="input sm:w-64"
                    type="search"
                    aria-label="Daire, plaka veya yer numarasıyla ara"
                    placeholder="Daire, plaka veya yer no"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>
              {zoneList.map((zone) => (
                <LotPlan
                  key={zone.id}
                  zone={zone}
                  assignments={bySpot}
                  matches={matches}
                  onSelect={(s) => setSpotId(s.id)}
                  onAdd={() => setAddZoneId(zone.id)}
                />
              ))}
            </div>
          ) : null}
          {tab === "requests" ? (
            <RequestsTab
              key={termYear}
              siteId={siteId}
              kurumName={kurum.data?.name ?? "Site"}
              termYear={termYear}
              requests={requestList}
              assignments={assigned}
              units={units.data}
              onNotice={setNotice}
            />
          ) : null}
          {tab === "rotation" ? (
            <RotationTab
              key={termYear}
              siteId={siteId}
              kurumName={kurum.data?.name ?? "Site"}
              termYear={termYear}
              plan={plan}
              assignments={assigned}
              requests={requestList}
              units={units.data}
              zones={zoneList}
              onMove={setSpotId}
              onNotice={setNotice}
            />
          ) : null}
          {spot && zoneOf ? (
            <SpotDrawer
              key={`${spot.id}-${termYear}`}
              siteId={siteId}
              termYear={termYear}
              spot={spot}
              zone={zoneOf}
              zones={zoneList}
              assignment={bySpot.get(spot.id)}
              assignments={assigned}
              requests={requestList}
              units={units.data}
              onClose={() => setSpotId(null)}
              onDone={(message) => {
                setSpotId(null);
                setNotice(message);
              }}
            />
          ) : null}
          {addZone ? (
            <AddSpots
              zone={addZone}
              onClose={() => setAddZoneId(null)}
              onDone={(message) => {
                setAddZoneId(null);
                setNotice(message);
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
