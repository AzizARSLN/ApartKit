import { Accessibility, Bike, Plus, Zap } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import {
  type ParkingAssignmentRow,
  type ParkingSpot,
  type ParkingZone,
  SPOT_STATUS_LABELS,
  SPOT_TYPE_LABELS,
} from "./types";
import { unitLabel } from "../../lib/units";

const BAY_WIDTH = 92;
const TYPE_ICONS = { DISABLED: Accessibility, EV: Zap, MOTORCYCLE: Bike } as const;

/** Genişliğe sığan yer sayısı; yerler karşılıklı iki sıra ve arada yol olarak çizilir. */
function useBaysPerRow() {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(8);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCount(Math.max(2, Math.floor((el.clientWidth - 32) / BAY_WIDTH)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, count };
}

export function LotPlan({
  zone,
  assignments,
  matches,
  onSelect,
  onAdd,
}: {
  zone: ParkingZone;
  assignments: Map<number, ParkingAssignmentRow>;
  /** Arama açıkken eşleşen yerler; null ise arama yok. */
  matches: Set<number> | null;
  onSelect: (spot: ParkingSpot) => void;
  onAdd: () => void;
}) {
  const { ref, count } = useBaysPerRow();
  const taken = zone.spots.filter((s) => assignments.has(s.id)).length;
  const blocked = zone.spots.filter((s) => s.status !== "ACTIVE" && !assignments.has(s.id)).length;
  const free = zone.spots.length - taken - blocked;
  const rows: ParkingSpot[][] = [];
  // Son sırada tek yer kalmasın diye sıralar eşit uzunlukta bölünür.
  const perRow = Math.ceil(zone.spots.length / Math.max(1, Math.ceil(zone.spots.length / count)));
  for (let i = 0; i < zone.spots.length; i += perRow) rows.push(zone.spots.slice(i, i + perRow));

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-2 mb-2">
        <div>
          <h2 className="text-lg">{zone.name}</h2>
          <p className="muted text-sm">
            {zone.spots.length === 0
              ? "Henüz park yeri yok"
              : `${zone.spots.length} yerin ${taken} tanesi dolu, ${free} tanesi boş${blocked ? `, ${blocked} tanesi kullanım dışı` : ""}`}
          </p>
        </div>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onAdd}>
          <Plus size={15} aria-hidden /> Yer ekle
        </button>
      </div>
      <div className={`lot ${zone.zoneType === "COVERED" ? "is-covered" : ""}`} ref={ref}>
        {zone.spots.length === 0 ? (
          <p className="lot-empty">Bu alana yer numaralarını eklediğinizde plan burada çizilir.</p>
        ) : null}
        {rows.map((row, i) => (
          <div
            key={row[0]?.id}
            className={`lot-row ${i % 2 ? "is-lower" : "is-upper"}`}
            style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 128px))` }}
          >
            {row.map((spot) => (
              <Bay
                key={spot.id}
                spot={spot}
                assignment={assignments.get(spot.id)}
                dimmed={matches !== null && !matches.has(spot.id)}
                onSelect={() => onSelect(spot)}
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Bay({
  spot,
  assignment,
  dimmed,
  onSelect,
}: {
  spot: ParkingSpot;
  assignment?: ParkingAssignmentRow;
  dimmed: boolean;
  onSelect: () => void;
}) {
  const Icon = spot.spotType === "STANDARD" ? null : TYPE_ICONS[spot.spotType];
  const state = assignment
    ? `${unitLabel(assignment)}, ${assignment.plate ?? "plaka yok"}`
    : spot.status === "ACTIVE"
      ? "boş"
      : SPOT_STATUS_LABELS[spot.status];
  return (
    <button
      type="button"
      className={`bay type-${spot.spotType.toLowerCase()} ${assignment ? "" : `status-${spot.status.toLowerCase()}`} ${dimmed ? "is-dimmed" : ""}`}
      aria-label={`${spot.spotNo}, ${SPOT_TYPE_LABELS[spot.spotType]}: ${state}`}
      title={assignment ? unitLabel(assignment) : undefined}
      onClick={onSelect}
    >
      <span className="bay-no">
        {spot.spotNo}
        {Icon ? <Icon size={13} aria-hidden /> : null}
      </span>
      {assignment ? (
        <span className="car">
          <b>D{assignment.unitNo}</b>
          <span className="plate">{assignment.plate ?? "Plaka yok"}</span>
        </span>
      ) : (
        <span className="bay-state">{spot.status === "ACTIVE" ? "" : SPOT_STATUS_LABELS[spot.status]}</span>
      )}
    </button>
  );
}
