import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Printer } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ConfirmButton, Drawer, Field } from "../../components/Drawer";
import { EmptyState, FormError, formatDateTr } from "../../components/ui";
import { api } from "../../lib/api";
import { todayLocal } from "../../lib/dates";
import { printHtmlDocument } from "../../lib/printHtml";
import { unitLabel, type UnitOption } from "../../lib/units";
import { buildRequestFormHtml } from "./print";
import { VehicleSelect } from "./SpotDrawer";
import {
  AREA_LABELS,
  type CurrentArea,
  type ParkingAssignmentRow,
  type ParkingRequestRow,
  REQUEST_STATUS_LABELS,
  VEHICLE_LABELS,
  type ZoneType,
} from "./types";

const STATUS_BADGES: Record<string, string> = {
  PENDING: "badge-warn",
  APPROVED: "badge-ok",
  WAITLIST: "",
  REJECTED: "badge-danger",
  CANCELLED: "badge-quiet",
};

export function RequestsTab({
  siteId,
  kurumName,
  termYear,
  requests,
  assignments,
  units,
  onNotice,
}: {
  siteId: number;
  kurumName: string;
  termYear: number;
  requests: ParkingRequestRow[];
  assignments: ParkingAssignmentRow[];
  units: UnitOption[];
  onNotice: (message: string) => void;
}) {
  const [editing, setEditing] = useState<ParkingRequestRow | "new" | null>(null);
  const [status, setStatus] = useState("");
  const spotNoById = new Map(assignments.map((a) => [a.spotId, a.spotNo]));
  const statuses = Object.keys(REQUEST_STATUS_LABELS).filter((s) => requests.some((r) => r.status === s));
  const visible = requests.filter((r) => !statuses.includes(status) || r.status === status);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tabs" role="group" aria-label="Talepleri süz">
          <button type="button" aria-pressed={!statuses.includes(status)} onClick={() => setStatus("")}>
            Tümü <span className="count">{requests.length}</span>
          </button>
          {statuses.map((s) => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
              {REQUEST_STATUS_LABELS[s]} <span className="count">{requests.filter((r) => r.status === s).length}</span>
            </button>
          ))}
        </div>
        <button className="btn" type="button" onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden /> Talep ekle
        </button>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title={`${termYear} için otopark talebi yok`}
          hint="Dairelerin araç ve yer isteklerini ekleyin; yıllık dağıtım bu taleplere göre yapılır."
        />
      ) : (
        <div className="table-wrap">
          <table className="data plain dues">
            <thead>
              <tr>
                <th>Daire</th>
                <th>Araç</th>
                <th>Durum</th>
                <th>İstediği yer</th>
                <th>Talep tarihi</th>
                <th>
                  <span className="sr-only">İşlem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} className="is-clickable" onClick={() => setEditing(r)}>
                  <td className="unit-no">{r.blockName ? unitLabel(r) : r.unitNo}</td>
                  <td className="resident">
                    <span className="plate">{r.plate}</span>
                    <small className="muted block mt-1">
                      {r.vehicleModel ?? VEHICLE_LABELS[r.vehicleType]}
                      {r.priority === "DISABLED" ? ", engelli önceliği" : ""}
                    </small>
                  </td>
                  <td className="state">
                    <span className={`badge ${STATUS_BADGES[r.status] ?? ""}`}>
                      {REQUEST_STATUS_LABELS[r.status] ?? r.status}
                    </span>
                    {r.assignedSpotId && spotNoById.has(r.assignedSpotId) ? (
                      <small className="muted block mt-1">{spotNoById.get(r.assignedSpotId)}</small>
                    ) : null}
                  </td>
                  <td data-label="İstediği yer">{AREA_LABELS[r.requestedArea]}</td>
                  <td data-label="Talep tarihi">{formatDateTr(r.requestDate)}</td>
                  <td className="action">
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      aria-label={`${unitLabel(r)} talebini düzenle`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(r);
                      }}
                    >
                      Düzenle
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <RequestDrawer
          key={editing === "new" ? "new" : editing.id}
          siteId={siteId}
          kurumName={kurumName}
          termYear={termYear}
          request={editing === "new" ? null : editing}
          assignments={assignments}
          units={units}
          onClose={() => setEditing(null)}
          onDone={(message) => {
            setEditing(null);
            onNotice(message);
          }}
        />
      ) : null}
    </div>
  );
}

function RequestDrawer({
  siteId,
  kurumName,
  termYear,
  request,
  assignments,
  units,
  onClose,
  onDone,
}: {
  siteId: number;
  kurumName: string;
  termYear: number;
  request: ParkingRequestRow | null;
  assignments: ParkingAssignmentRow[];
  units: UnitOption[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    unitId: request ? String(request.unitId) : "",
    plate: request?.plate ?? "",
    vehicleType: request?.vehicleType ?? ("AUTOMOBILE" as const),
    vehicleModel: request?.vehicleModel ?? "",
    currentArea: request?.currentArea ?? ("NONE" as CurrentArea),
    requestedArea: request?.requestedArea ?? ("COVERED" as ZoneType),
    requestDate: request?.requestDate.slice(0, 10) ?? todayLocal(),
    priority: request?.priority ?? ("NORMAL" as const),
    note: request?.note ?? "",
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }) as typeof f);
  const unit = units.find((u) => String(u.id) === form.unitId);
  const valid = !!form.unitId && form.plate.trim().length >= 3 && !!form.requestDate;

  const save = useMutation({
    mutationFn: () => {
      const common = {
        vehicleType: form.vehicleType,
        plate: form.plate.trim(),
        currentArea: form.currentArea,
        requestedArea: form.requestedArea,
        requestDate: form.requestDate,
        priority: form.priority,
      };
      return request
        ? api(`/parking/requests/${request.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              ...common,
              vehicleModel: form.vehicleModel.trim() || null,
              note: form.note.trim() || null,
            }),
          })
        : api("/parking/requests", {
            method: "POST",
            body: JSON.stringify({
              ...common,
              siteId,
              termYear,
              unitId: Number(form.unitId),
              vehicleModel: form.vehicleModel.trim() || undefined,
              note: form.note.trim() || undefined,
            }),
          });
    },
    onSuccess: async () => {
      await qc.invalidateQueries();
      onDone(request ? `${unitLabel(request)} talebi güncellendi.` : `${unit ? unitLabel(unit) : "Daire"} için talep eklendi.`);
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/parking/requests/${request?.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      onDone("Talep silindi.");
    },
  });

  return (
    <Drawer
      title={request ? `${unitLabel(request)} talebi` : "Otopark talebi ekle"}
      subtitle={`${termYear} yılı`}
      onClose={onClose}
    >
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        {request ? null : (
          <Field label="Daire">
            <select
              className="select"
              required
              data-autofocus
              value={form.unitId}
              onChange={(e) => {
                const held = assignments.find((a) => String(a.unitId) === e.target.value);
                set({ unitId: e.target.value, currentArea: held?.zoneType ?? "NONE" });
              }}
            >
              <option value="">Daire seçin</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <fieldset className="seg">
          <legend>İstediği yer</legend>
          {(["COVERED", "OPEN"] as const).map((area) => (
            <label key={area}>
              <input
                type="radio"
                name="area"
                checked={form.requestedArea === area}
                onChange={() => set({ requestedArea: area })}
              />
              <span>{AREA_LABELS[area]}</span>
            </label>
          ))}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Plaka">
            <input
              className="input uppercase"
              required
              minLength={3}
              maxLength={24}
              autoComplete="off"
              spellCheck={false}
              placeholder="34 ABC 123"
              value={form.plate}
              onChange={(e) => set({ plate: e.target.value })}
            />
          </Field>
          <Field label="Araç türü">
            <VehicleSelect value={form.vehicleType} onChange={(vehicleType) => set({ vehicleType })} />
          </Field>
          <Field label="Marka ve model">
            <input
              className="input"
              placeholder="Toyota Corolla"
              value={form.vehicleModel}
              onChange={(e) => set({ vehicleModel: e.target.value })}
            />
          </Field>
          <Field label="Şu anki yeri">
            <select
              className="select"
              value={form.currentArea}
              onChange={(e) => set({ currentArea: e.target.value as CurrentArea })}
            >
              <option value="NONE">Yeri yok</option>
              <option value="COVERED">Kapalı otopark</option>
              <option value="OPEN">Açık otopark</option>
            </select>
          </Field>
          <Field label="Talep tarihi">
            <input
              className="input"
              type="date"
              required
              value={form.requestDate}
              onChange={(e) => set({ requestDate: e.target.value })}
            />
          </Field>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={form.priority === "DISABLED"}
            onChange={(e) => set({ priority: e.target.checked ? "DISABLED" : "NORMAL" })}
          />
          <span>
            Engelli önceliği var
            <small className="muted block">Dağıtımda ilk sırada değerlendirilir.</small>
          </span>
        </label>
        <Field label="Not (isteğe bağlı)">
          <input className="input" value={form.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        <FormError error={save.error ?? remove.error} />
        <div className="flex flex-wrap gap-2">
          <button className="btn" type="submit" disabled={!valid || save.isPending}>
            {request ? "Talebi kaydet" : "Talebi ekle"}
          </button>
          {request ? (
            <>
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() =>
                  printHtmlDocument(buildRequestFormHtml(kurumName, request), `otopark-talep-daire-${request.unitNo}`)
                }
              >
                <Printer size={16} aria-hidden /> Formu yazdır
              </button>
              <ConfirmButton
                className="btn btn-danger"
                question="Bu talep kalıcı olarak silinsin mi?"
                confirmLabel="Talebi sil"
                pending={remove.isPending}
                onConfirm={() => remove.mutate()}
              >
                Talebi sil
              </ConfirmButton>
            </>
          ) : null}
        </div>
      </form>
    </Drawer>
  );
}
