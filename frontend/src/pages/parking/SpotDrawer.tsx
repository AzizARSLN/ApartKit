import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ConfirmButton, Drawer, Field } from "../../components/Drawer";
import { FormError } from "../../components/ui";
import { api } from "../../lib/api";
import { unitLabel, type UnitOption } from "../../lib/units";
import {
  AREA_LABELS,
  type ParkingAssignmentRow,
  type ParkingRequestRow,
  type ParkingSpot,
  type ParkingZone,
  SPOT_STATUS_LABELS,
  SPOT_TYPE_LABELS,
  type SpotStatus,
  type SpotType,
  VEHICLE_LABELS,
  type VehicleType,
} from "./types";

export function SpotDrawer({
  siteId,
  termYear,
  spot,
  zone,
  zones,
  assignment,
  assignments,
  requests,
  units,
  onClose,
  onDone,
}: {
  siteId: number;
  termYear: number;
  spot: ParkingSpot;
  zone: ParkingZone;
  zones: ParkingZone[];
  assignment?: ParkingAssignmentRow;
  assignments: ParkingAssignmentRow[];
  requests: ParkingRequestRow[];
  units: UnitOption[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [unitId, setUnitId] = useState(assignment ? String(assignment.unitId) : "");
  const [plate, setPlate] = useState(assignment?.plate ?? "");
  const [vehicle, setVehicle] = useState<VehicleType>(assignment?.vehicleType ?? "AUTOMOBILE");

  const waiting = requests.filter(
    (r) => (r.status === "PENDING" || r.status === "WAITLIST") && r.requestedArea === zone.zoneType,
  );
  const spotsOf = new Map<number, string[]>();
  for (const a of assignments) spotsOf.set(a.unitId, [...(spotsOf.get(a.unitId) ?? []), a.spotNo]);
  const unit = units.find((u) => String(u.id) === unitId);

  const finish = async (message: string) => {
    await qc.invalidateQueries();
    onDone(message);
  };
  const assign = useMutation({
    mutationFn: () =>
      api("/parking/assignments/manual", {
        method: "POST",
        body: JSON.stringify({
          siteId,
          termYear,
          spotId: spot.id,
          unitId: Number(unitId),
          vehicleType: vehicle,
          plate: plate.trim() || undefined,
        }),
      }),
    onSuccess: () =>
      finish(
        assignment
          ? `${spot.spotNo} bilgileri güncellendi.`
          : `${spot.spotNo}, ${unit ? unitLabel(unit) : "seçilen daire"} için ayrıldı.`,
      ),
  });
  const release = useMutation({
    mutationFn: (id: number) => api(`/parking/assignments/${id}`, { method: "DELETE" }),
    onSuccess: () => finish(`${spot.spotNo} boşaltıldı.`),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (unitId) assign.mutate();
  };

  return (
    <Drawer title={spot.spotNo} subtitle={`${zone.name}, ${termYear} yılı`} onClose={onClose}>
      {assignment ? (
        <MoveCar zones={zones} from={zone} assignment={assignment} assignments={assignments} onDone={finish} />
      ) : null}
      {spot.status === "MAINTENANCE" && !assignment ? (
        <p>Bu yer bakımda. Daireye vermek için aşağıdan durumunu “Aktif” yapın.</p>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          {!assignment && waiting.length > 0 ? (
            <div className="field">
              <span>Bekleyen talepten seç</span>
              <div className="choices">
                {waiting.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={String(r.unitId) === unitId && r.plate === plate}
                    onClick={() => {
                      setUnitId(String(r.unitId));
                      setPlate(r.plate);
                      setVehicle(r.vehicleType);
                    }}
                  >
                    {unitLabel(r)} <small>{r.plate}</small>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {assignment ? null : (
            <Field label="Daire">
              <select className="select" required value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                <option value="">Daire seçin</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {unitLabel(u)}
                    {spotsOf.has(u.id) ? ` (yeri var: ${spotsOf.get(u.id)?.join(", ")})` : ""}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Plaka">
              <input
                className="input uppercase"
                autoComplete="off"
                spellCheck={false}
                placeholder="34 ABC 123"
                value={plate}
                onChange={(e) => setPlate(e.target.value)}
              />
            </Field>
            <Field label="Araç türü">
              <VehicleSelect value={vehicle} onChange={setVehicle} />
            </Field>
          </div>
          <p className="muted text-sm">Elle verdiğiniz veya değiştirdiğiniz yer, dağıtım yeniden çalışsa da korunur.</p>
          <FormError error={assign.error ?? release.error} />
          <div className="flex flex-wrap gap-2">
            <button className={assignment ? "btn btn-ghost" : "btn"} type="submit" disabled={!unitId || assign.isPending}>
              {assignment ? "Araç bilgisini kaydet" : "Yeri daireye ver"}
            </button>
            {assignment ? (
              <ConfirmButton
                className="btn btn-ghost"
                question={`${unitLabel(assignment)} bu yeri kaybeder.`}
                confirmLabel="Yeri boşalt"
                pending={release.isPending}
                onConfirm={() => release.mutate(assignment.id)}
              >
                Yeri boşalt
              </ConfirmButton>
            ) : null}
          </div>
        </form>
      )}
      <SpotSettings spot={spot} zone={zone} occupied={!!assignment} onDone={finish} />
    </Drawer>
  );
}

/** Aracı başka yere alır; yer doluysa iki araç yer değiştirir. */
function MoveCar({
  zones,
  from,
  assignment,
  assignments,
  onDone,
}: {
  zones: ParkingZone[];
  from: ParkingZone;
  assignment: ParkingAssignmentRow;
  assignments: ParkingAssignmentRow[];
  onDone: (message: string) => Promise<void>;
}) {
  const [target, setTarget] = useState("");
  const bySpot = new Map(assignments.map((a) => [a.spotId, a]));
  const spots = zones.flatMap((z) => z.spots.map((s) => ({ ...s, zone: z })));
  const chosen = spots.find((s) => String(s.id) === target);
  const other = chosen ? bySpot.get(chosen.id) : undefined;
  // Önce karşı alan: en sık yapılan iş içeri ya da dışarı almak.
  const groups = [...zones].sort((a, b) => Number(a.zoneType === from.zoneType) - Number(b.zoneType === from.zoneType));
  const move = useMutation({
    mutationFn: () =>
      api(`/parking/assignments/${assignment.id}/move`, {
        method: "POST",
        body: JSON.stringify({ spotId: Number(target), swapWithId: other?.id ?? null }),
      }),
    onSuccess: () =>
      onDone(
        other
          ? `${unitLabel(assignment)}, ${chosen?.spotNo} numaraya; ${unitLabel(other)}, ${assignment.spotNo} numaraya geçti.`
          : `${unitLabel(assignment)}, ${chosen?.spotNo} numaraya geçti.`,
      ),
  });
  return (
    <form
      className="space-y-3 mb-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (target) move.mutate();
      }}
    >
      <p className="text-lg font-semibold">{unitLabel(assignment)}</p>
      <Field label="Bu aracı başka yere al">
        <select className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Yer seçin</option>
          {groups.map((z) => (
            <optgroup key={z.id} label={z.name}>
              {z.spots
                .filter((s) => s.id !== assignment.spotId && (bySpot.has(s.id) || s.status === "ACTIVE"))
                .map((s) => {
                  const a = bySpot.get(s.id);
                  return (
                    <option key={s.id} value={s.id}>
                      {s.spotNo}: {a ? `${unitLabel(a)}${a.plate ? `, ${a.plate}` : ""}` : "boş"}
                    </option>
                  );
                })}
            </optgroup>
          ))}
        </select>
      </Field>
      {chosen ? (
        <p className="text-sm" role="status">
          {other
            ? `${unitLabel(assignment)}, ${chosen.spotNo} numaraya; ${unitLabel(other)}, ${assignment.spotNo} numaraya geçer.`
            : `${unitLabel(assignment)}, ${chosen.spotNo} numaraya geçer; ${assignment.spotNo} boş kalır.`}
        </p>
      ) : null}
      <FormError error={move.error} />
      <button className="btn" type="submit" disabled={!target || move.isPending}>
        {other ? "Yerlerini değiştir" : chosen ? `${chosen.spotNo} numaraya al` : "Yeri değiştir"}
      </button>
    </form>
  );
}

export function VehicleSelect({ value, onChange }: { value: VehicleType; onChange: (v: VehicleType) => void }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value as VehicleType)}>
      {Object.entries(VEHICLE_LABELS).map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  );
}

function TypeSelect({ value, onChange }: { value: SpotType; onChange: (v: SpotType) => void }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value as SpotType)}>
      {Object.entries(SPOT_TYPE_LABELS).map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  );
}

function SpotSettings({
  spot,
  zone,
  occupied,
  onDone,
}: {
  spot: ParkingSpot;
  zone: ParkingZone;
  occupied: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState({
    spotNo: spot.spotNo,
    spotType: spot.spotType,
    status: spot.status,
    note: spot.note ?? "",
  });
  const save = useMutation({
    mutationFn: () =>
      api(`/parking/spots/${spot.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...draft, spotNo: draft.spotNo.trim(), note: draft.note.trim() || null }),
      }),
    onSuccess: () => onDone(`${draft.spotNo.trim()} kaydedildi.`),
  });
  const remove = useMutation({
    mutationFn: () => api(`/parking/spots/${spot.id}`, { method: "DELETE" }),
    onSuccess: () => onDone(`${spot.spotNo} silindi.`),
  });
  return (
    <details className="drawer-section" open={spot.status !== "ACTIVE" || undefined}>
      <summary>Park yeri ayarları</summary>
      <div className="grid gap-4 sm:grid-cols-2 mt-3">
        <Field label="Yer numarası">
          <input
            className="input"
            maxLength={32}
            value={draft.spotNo}
            onChange={(e) => setDraft({ ...draft, spotNo: e.target.value })}
          />
        </Field>
        <Field label="Tür">
          <TypeSelect value={draft.spotType} onChange={(spotType) => setDraft({ ...draft, spotType })} />
        </Field>
        <Field
          label="Durum"
          hint={draft.status === "ACTIVE" ? undefined : "Yıllık dağıtımda bu yer kullanılmaz."}
        >
          <select
            className="select"
            value={draft.status}
            onChange={(e) => setDraft({ ...draft, status: e.target.value as SpotStatus })}
          >
            {Object.entries(SPOT_STATUS_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Not">
          <input
            className="input"
            maxLength={500}
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
          />
        </Field>
      </div>
      <FormError error={save.error ?? remove.error} />
      <div className="flex flex-wrap gap-2 mt-4">
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          disabled={!draft.spotNo.trim() || save.isPending}
          onClick={() => save.mutate()}
        >
          Ayarları kaydet
        </button>
        {occupied ? null : (
          <ConfirmButton
            className="btn btn-danger btn-sm"
            question={`${spot.spotNo}, ${AREA_LABELS[zone.zoneType]?.toLocaleLowerCase("tr")} planından silinsin mi?`}
            confirmLabel="Yeri sil"
            pending={remove.isPending}
            onConfirm={() => remove.mutate()}
          >
            Yeri sil
          </ConfirmButton>
        )}
      </div>
    </details>
  );
}

export function AddSpots({
  zone,
  onClose,
  onDone,
}: {
  zone: ParkingZone;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [prefix, setPrefix] = useState(zone.zoneType === "COVERED" ? "K-" : "A-");
  // Var olan en büyük numaradan devam et.
  const [start, setStart] = useState(() =>
    String(Math.max(0, ...zone.spots.map((s) => Number(/(\d+)\D*$/.exec(s.spotNo)?.[1] ?? 0))) + 1),
  );
  const [count, setCount] = useState("10");
  const [type, setType] = useState<SpotType>("STANDARD");
  const from = Number(start);
  const total = Number(count);
  const valid = Number.isInteger(from) && from >= 1 && from <= 999 && Number.isInteger(total) && total >= 1 && total <= 200;
  const name = (n: number) => `${prefix}${String(n).padStart(2, "0")}`;

  const add = useMutation({
    mutationFn: () =>
      api<{ createdCount: number; skippedCount: number }>("/parking/spots/bulk", {
        method: "POST",
        body: JSON.stringify({ zoneId: zone.id, prefix, startNo: from, count: total, padDigits: 2, spotType: type }),
      }),
    onSuccess: async (res) => {
      await qc.invalidateQueries();
      onDone(
        `${res.createdCount} park yeri eklendi.${res.skippedCount ? ` ${res.skippedCount} numara zaten vardı, atlandı.` : ""}`,
      );
    },
  });
  return (
    <Drawer title="Park yeri ekle" subtitle={zone.name} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) add.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Numara ön eki">
            <input className="input" maxLength={12} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </Field>
          <Field label="Tür">
            <TypeSelect value={type} onChange={setType} />
          </Field>
          <Field label="İlk numara">
            <input
              className="input"
              type="number"
              min={1}
              max={999}
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </Field>
          <Field label="Kaç yer eklenecek">
            <input
              className="input"
              type="number"
              min={1}
              max={200}
              data-autofocus
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </Field>
        </div>
        {valid ? (
          <p className="text-sm">
            {total === 1 ? `${name(from)} eklenecek.` : `${name(from)} ile ${name(from + total - 1)} arası eklenecek.`}
          </p>
        ) : null}
        <FormError error={add.error} />
        <button className="btn" type="submit" disabled={!valid || add.isPending}>
          {valid ? `${total} park yeri ekle` : "Park yeri ekle"}
        </button>
      </form>
    </Drawer>
  );
}
