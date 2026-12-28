import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileDown, Printer } from "lucide-react";
import { useState } from "react";
import { ConfirmButton, Field } from "../../components/Drawer";
import { EmptyState, FormError, formatDateTr } from "../../components/ui";
import { api } from "../../lib/api";
import { printHtmlDocument } from "../../lib/printHtml";
import { unitLabel, type UnitOption } from "../../lib/units";
import { buildRotationMinutesHtml } from "./print";
import { buildShareSheetHtml } from "./shareSheet";
import {
  ACTION_LABELS,
  AREA_LABELS,
  effectiveAction,
  type ParkingAssignmentRow,
  type ParkingRequestRow,
  type ParkingZone,
  type RotationPlan,
  type RotationPreview,
} from "./types";

type Line = {
  key: number;
  spotNo: string;
  area: string;
  unit: string;
  plate: string | null;
  previousArea: string | null;
  action: string;
  note: string | null;
  onMove?: () => void;
};

export function RotationTab({
  siteId,
  kurumName,
  termYear,
  plan,
  assignments,
  requests,
  units,
  zones,
  onMove,
  onNotice,
}: {
  siteId: number;
  kurumName: string;
  termYear: number;
  plan: RotationPlan | null;
  assignments: ParkingAssignmentRow[];
  requests: ParkingRequestRow[];
  units: UnitOption[];
  zones: ParkingZone[];
  /** Yerin panelini açar; araç oradan taşınır. */
  onMove: (spotId: number) => void;
  onNotice: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [startUnitNo, setStartUnitNo] = useState(plan?.startUnitNo ?? units[0]?.unitNo ?? "");
  const [outUnitNo, setOutUnitNo] = useState(plan?.outUnitNo ?? plan?.startUnitNo ?? units[0]?.unitNo ?? "");
  const [swapCount, setSwapCount] = useState(plan ? String(plan.swapCount ?? "") : "1");
  const [showPlates, setShowPlates] = useState(true);
  const [decisionNo, setDecisionNo] = useState(plan?.decisionNo ?? "");
  const [decisionDate, setDecisionDate] = useState(plan?.decisionDate?.slice(0, 10) ?? "");
  const [reopened, setReopened] = useState(false);
  const locked = plan?.status === "FINALIZED" && !reopened;
  const spotCount = zones.reduce((n, z) => n + z.spots.length, 0);
  const order = {
    startUnitNo,
    outUnitNo,
    swapCount: swapCount.trim() === "" ? null : Number(swapCount),
  };
  const countValid = order.swapCount === null || (Number.isInteger(order.swapCount) && order.swapCount >= 0);
  const unitNos = [...new Set(units.map((u) => u.unitNo))];
  const unitById = new Map(units.map((u) => [u.id, u]));

  const preview = useMutation({
    mutationFn: () =>
      api<RotationPreview>("/parking/rotation/preview", {
        method: "POST",
        body: JSON.stringify({ siteId, termYear, ...order }),
      }),
  });
  const apply = useMutation({
    mutationFn: (finalize: boolean) =>
      api("/parking/rotation/apply", {
        method: "POST",
        body: JSON.stringify({
          siteId,
          termYear,
          ...order,
          decisionNo: decisionNo.trim(),
          decisionDate: decisionDate || undefined,
          finalize,
          reopen: reopened,
        }),
      }),
    onSuccess: async (_res, finalize) => {
      await qc.invalidateQueries();
      preview.reset();
      setReopened(false);
      onNotice(
        finalize ? `${termYear} dağıtımı kesinleşti.` : `${termYear} dağıtımı taslak olarak kaydedildi.`,
      );
    },
  });

  const printMinutes = () =>
    printHtmlDocument(
      buildRotationMinutesHtml({
        kurumName,
        termYear,
        startUnitNo: plan?.startUnitNo ?? startUnitNo,
        outUnitNo: plan ? plan.outUnitNo : outUnitNo,
        decisionNo: plan?.decisionNo,
        decisionDate: plan?.decisionDate,
        draft: plan?.status !== "FINALIZED",
        rows: assignments.map((a) => ({ ...a, area: a.zoneType })),
      }),
      `otopark-tutanak-${termYear}`,
    );

  const printShare = () =>
    printHtmlDocument(
      buildShareSheetHtml({
        kurumName,
        termYear,
        draft: plan?.status !== "FINALIZED",
        zones,
        assignments,
        requests,
        showPlates,
      }),
      `otopark-${termYear}`,
    );

  const result = preview.data;
  const openRequests = requests.filter((r) => !["REJECTED", "CANCELLED"].includes(r.status)).length;

  return (
    <div className="space-y-6">
      {locked ? (
        <div className="surface p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg">{termYear} dağıtımı kesinleşti</h2>
            <p className="muted text-sm mt-1">
              Kapalıya giriş Daire {plan.startUnitNo}, çıkış Daire {plan.outUnitNo ?? plan.startUnitNo} ile başladı{plan.decisionNo ? `, karar no ${plan.decisionNo}` : ""}
              {plan.decisionDate ? `, ${formatDateTr(plan.decisionDate)}` : ""}. Araçları aşağıdaki listeden yine
              taşıyabilirsiniz.
            </p>
          </div>
          <ConfirmButton
            className="btn btn-ghost"
            question="Kesinleşen listenin yerine yenisi hazırlanır."
            confirmLabel="Yeniden aç"
            onConfirm={() => setReopened(true)}
          >
            Dağıtımı yeniden aç
          </ConfirmButton>
        </div>
      ) : (
        <form
          className="surface p-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            preview.mutate();
          }}
        >
          <div>
            <h2 className="text-lg">{termYear} dağıtımını hazırla</h2>
            <p className="muted text-sm mt-1 max-w-[70ch]">
              Açıkta olup kapalı isteyenler sırayla içeri girer, kapalıdakiler sırayla dışarı çıkar; ikisi yer
              değiştirir. Talep vermeyen daireler {termYear - 1} yerinde kalır. Kaydettikten sonra araçları elle
              taşıyabilirsiniz.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Dışarı çıkış hangi daireden başlasın">
              <select
                className="select"
                value={outUnitNo}
                onChange={(e) => {
                  setOutUnitNo(e.target.value);
                  preview.reset();
                }}
              >
                {unitNos.map((no) => (
                  <option key={no} value={no}>
                    Daire {no}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="İçeri giriş hangi daireden başlasın">
              <select
                className="select"
                value={startUnitNo}
                onChange={(e) => {
                  setStartUnitNo(e.target.value);
                  preview.reset();
                }}
              >
                {unitNos.map((no) => (
                  <option key={no} value={no}>
                    Daire {no}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Kaç araç yer değiştirsin" hint="Boş bırakırsanız kapalı isteyen her daire için.">
              <input
                className="input"
                type="number"
                min={0}
                max={999}
                value={swapCount}
                onChange={(e) => {
                  setSwapCount(e.target.value);
                  preview.reset();
                }}
              />
            </Field>
            <Field label="Genel kurul karar no">
              <input
                className="input"
                maxLength={32}
                placeholder="2026/12"
                value={decisionNo}
                onChange={(e) => setDecisionNo(e.target.value)}
              />
            </Field>
            <Field label="Karar tarihi">
              <input
                className="input"
                type="date"
                value={decisionDate}
                onChange={(e) => setDecisionDate(e.target.value)}
              />
            </Field>
          </div>
          <FormError error={preview.error ?? apply.error} />
          {spotCount === 0 ? (
            <p className="text-sm">Dağıtım için önce Yerleşim sekmesinden park yeri ekleyin.</p>
          ) : null}
          <button className="btn" type="submit" disabled={!startUnitNo || !countValid || spotCount === 0 || preview.isPending}>
            {preview.isPending ? "Hesaplanıyor…" : `Dağıtımı göster${openRequests ? ` (${openRequests} talep)` : ""}`}
          </button>
        </form>
      )}

      {result && !locked ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg">Önerilen dağıtım, henüz kaydedilmedi</h2>
              <p className="muted text-sm mt-1">
                Kapalıda {result.summary.coveredAssigned}/{result.summary.coveredTotal}, açıkta{" "}
                {result.summary.openAssigned}/{result.summary.openTotal} yer dolu. {result.summary.movedInCount} araç
                kapalıya, {result.summary.movedOutCount} araç açığa geçiyor.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-ghost"
                type="button"
                disabled={apply.isPending}
                onClick={() => apply.mutate(false)}
              >
                Taslak olarak kaydet
              </button>
              <ConfirmButton
                className="btn"
                question="Kesinleşen liste yeniden dağıtılmaz, araçlar tek tek taşınabilir."
                confirmLabel="Kesinleştir"
                pending={apply.isPending}
                onConfirm={() => apply.mutate(true)}
              >
                Dağıtımı kesinleştir
              </ConfirmButton>
            </div>
          </div>
          {result.waitlist.length > 0 ? (
            <div className="waitlist">
              <h3>Yer bekleyen {result.waitlist.length} kayıt</h3>
              <ul className="plain-list">
                {result.waitlist.map((w, i) => (
                  <li key={`${w.unitId}-${w.requestId ?? i}`}>
                    <strong>{unitLabel(unitById.get(w.unitId) ?? w)}</strong>
                    <span className="plate">{w.plate || "Plaka yok"}</span>
                    <span className="muted">{w.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.released.length > 0 ? (
            <p className="text-sm muted">
              Sahibinin bu yıl istemediği ve boş kalan yerler:{" "}
              {result.released.map((r) => `${r.spotNo} (${unitLabel(unitById.get(r.unitId) ?? r)})`).join(", ")}
            </p>
          ) : null}
          <Lines
            lines={result.assignments.map((a) => ({
              key: a.spotId,
              spotNo: a.spotNo,
              area: a.area,
              unit: unitLabel(unitById.get(a.unitId) ?? a),
              plate: a.plate,
              previousArea: a.previousArea,
              action: effectiveAction(a),
              note: a.note,
            }))}
          />
        </section>
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg">
              {termYear} listesi{plan?.status === "DRAFT" && assignments.length > 0 ? " (taslak)" : ""}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={showPlates} onChange={(e) => setShowPlates(e.target.checked)} />
                Plakalar görünsün
              </label>
              <button
                className="btn btn-sm"
                type="button"
                disabled={assignments.length === 0}
                onClick={printShare}
              >
                <FileDown size={15} aria-hidden /> Dairelere PDF
              </button>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                disabled={assignments.length === 0}
                onClick={printMinutes}
              >
                <Printer size={15} aria-hidden /> Tutanağı yazdır
              </button>
            </div>
          </div>
          {assignments.length === 0 ? (
            <EmptyState title={`${termYear} için kayıtlı dağıtım yok`} hint="Yukarıdan dağıtımı hazırlayıp kaydedin." />
          ) : (
            <Lines
              lines={assignments.map((a) => ({
                key: a.id,
                spotNo: a.spotNo,
                area: a.zoneType,
                unit: unitLabel(a),
                plate: a.plate,
                previousArea: a.previousArea,
                action: effectiveAction({ ...a, area: a.zoneType }),
                note: a.note ?? (a.rotationAction === "MANUAL" && a.previousArea ? "Elle değiştirildi" : null),
                onMove: () => onMove(a.spotId),
              }))}
            />
          )}
        </section>
      )}
    </div>
  );
}

const ACTION_BADGES: Record<string, string> = {
  MOVED_IN: "badge-ok",
  MOVED_OUT: "badge-warn",
  KEPT: "badge-quiet",
};

function Lines({ lines }: { lines: Line[] }) {
  return (
    <div className="table-wrap">
      <table className="data plain dues">
        <thead>
          <tr>
            <th>Yer</th>
            <th>Daire</th>
            <th>Değişiklik</th>
            <th>Plaka</th>
            <th>Alan</th>
            <th>Önceki yeri</th>
            {lines.some((l) => l.onMove) ? <th aria-label="İşlem" /> : null}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key}>
              <td className="unit-no">{l.spotNo}</td>
              <td className="resident">
                {l.unit}
                {l.note ? <small className="muted block">{l.note}</small> : null}
              </td>
              <td className="state">
                <span className={`badge ${ACTION_BADGES[l.action] ?? ""}`}>{ACTION_LABELS[l.action] ?? l.action}</span>
              </td>
              <td data-label="Plaka">{l.plate ? <span className="plate">{l.plate}</span> : "Yok"}</td>
              <td data-label="Alan">{AREA_LABELS[l.area]}</td>
              <td data-label="Önceki yeri">{l.previousArea ? AREA_LABELS[l.previousArea] : "Bilinmiyor"}</td>
              {l.onMove ? (
                <td>
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    aria-label={`${l.spotNo} numaradaki aracı taşı`}
                    onClick={l.onMove}
                  >
                    Taşı
                  </button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
