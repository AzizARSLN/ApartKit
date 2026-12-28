import { unitLabel } from "../../lib/units";
import type { ParkingAssignmentRow, ParkingRequestRow, ParkingZone } from "./types";

type Unit = { unitNo: string; blockName?: string | null };

function esc(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const byUnit = (a: Unit, b: Unit) =>
  (a.blockName ?? "").localeCompare(b.blockName ?? "", "tr", { numeric: true }) ||
  a.unitNo.localeCompare(b.unitNo, "tr", { numeric: true });

/** Dairelere dağıtılan yerleşim: ilk sayfa plan, ikinci sayfa daire listesi. */
export function buildShareSheetHtml(params: {
  kurumName: string;
  termYear: number;
  draft: boolean;
  zones: ParkingZone[];
  assignments: ParkingAssignmentRow[];
  requests: ParkingRequestRow[];
  showPlates: boolean;
}): string {
  const { kurumName, termYear, draft, zones, assignments, requests, showPlates } = params;
  const bySpot = new Map(assignments.map((a) => [a.spotId, a]));
  const changedArea = (a: ParkingAssignmentRow) =>
    (a.previousArea === "COVERED" || a.previousArea === "OPEN") && a.previousArea !== a.zoneType;
  const movers = assignments.filter(changedArea).sort(byUnit);
  const movedIn = movers.filter((a) => a.zoneType === "COVERED");
  const movedOut = movers.filter((a) => a.zoneType === "OPEN");

  const bay = (spot: ParkingZone["spots"][number]) => {
    const a = bySpot.get(spot.id);
    const plate = showPlates ? `<span class="pl">${esc(a?.plate) || "&nbsp;"}</span>` : "";
    const block = a?.blockName ? `<small>${esc(a.blockName)}</small>` : "";
    return `<div class="bay${a && changedArea(a) ? " moved" : ""}${a ? "" : " empty"}">
      <span class="no">${esc(spot.spotNo)}</span>
      <span class="who">${a ? `${block}<i>Daire</i><b>${esc(a.unitNo)}</b>` : "Boş"}</span>${plate}
    </div>`;
  };
  const lot = (zone: ParkingZone) => {
    const spots = zone.spots.filter((s) => s.status !== "MAINTENANCE" || bySpot.has(s.id));
    if (spots.length === 0) return "";
    const perRow = Math.ceil(spots.length / Math.ceil(spots.length / 9));
    return `<section class="zone ${zone.zoneType === "COVERED" ? "covered" : "open"}">
      <h2>${esc(zone.name)} <span>${spots.length} yer</span></h2>
      <div class="lot" style="grid-template-columns:repeat(${perRow},1fr)">${spots.map(bay).join("")}</div>
    </section>`;
  };

  const moveList = (title: string, rows: ParkingAssignmentRow[]) =>
    rows.length === 0
      ? ""
      : `<div><h3>${title}</h3><ul>${rows
        .map((a) => `<li><b>${esc(unitLabel(a))}</b> ${esc(a.spotNo)} numaraya geçiyor</li>`)
        .join("")}</ul></div>`;

  const rows = [...assignments].sort((a, b) => byUnit(a, b) || a.zoneType.localeCompare(b.zoneType));
  const lines = rows
    .map((a, i) => {
      const first = i === 0 || byUnit(rows[i - 1]!, a) !== 0;
      return `<tr class="${first ? "first" : ""}${changedArea(a) ? " moved" : ""}">
        <td class="d">${first ? esc(a.blockName ? `${a.blockName} ${a.unitNo}` : a.unitNo) : ""}</td>
        ${showPlates ? `<td class="p">${esc(a.plate ?? "")}</td>` : ""}
        <td>${a.zoneType === "COVERED" ? "Kapalı" : "Açık"}</td>
        <td class="n">${esc(a.spotNo)}</td></tr>`;
    });
  // Bir dairenin araçları iki sütuna bölünmesin
  let half = Math.ceil(rows.length / 2);
  while (half < rows.length && byUnit(rows[half - 1]!, rows[half]!) === 0) half += 1;
  const table = (part: string[]) =>
    `<table><thead><tr><th>Daire</th>${showPlates ? "<th>Plaka</th>" : ""}<th>Alan</th><th class="n">Yer no</th></tr></thead><tbody>${part.join("")}</tbody></table>`;

  const waiting = [
    ...new Map(
      requests
        .filter((r) => r.status === "WAITLIST" && r.requestedArea === "COVERED")
        .sort(byUnit)
        .map((r) => [r.unitId, r]),
    ).values(),
  ];

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${esc(kurumName)} ${termYear} otopark yerleşimi</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap">
<style>
  @page { size: A4 portrait; margin: 13mm 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font: 10pt/1.45 Geist, "Segoe UI", Arial, sans-serif; color: #20242a; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 10mm; margin-bottom: 7mm; }
  header p { margin: 0; }
  h1 { margin: 0; font-size: 25pt; line-height: 1.08; font-weight: 650; letter-spacing: -0.02em; }
  .site { font-size: 11pt; font-weight: 500; margin-bottom: 1.5mm; }
  .when { max-width: 66mm; font-size: 9pt; text-align: right; }
  .draft { display: inline-block; margin-top: 1.5mm; padding: 0.6mm 2.4mm; border: 0.4mm solid #a53a17; color: #a53a17; font-weight: 600; border-radius: 1mm; }
  h2 { margin: 0 0 2mm; font-size: 13pt; font-weight: 600; }
  h2 span { font-size: 9.5pt; font-weight: 400; color: #5a6069; margin-left: 1.5mm; }
  h3 { margin: 0 0 1mm; font-size: 10.5pt; font-weight: 600; }
  .zone { margin-bottom: 6mm; break-inside: avoid; }
  .lot { display: grid; row-gap: 4mm; padding: 3.5mm; border-radius: 1.5mm; }
  .covered .lot { background: #343b45; color: #f3f2ec; }
  .open .lot { background: #d9dbd8; color: #20242a; }
  .bay { display: flex; flex-direction: column; align-items: center; min-width: 0; height: 30mm; padding: 1.2mm 0.4mm; border: 0 solid #fff; border-width: 0 0.25mm; }
  .no { font-size: 8.5pt; font-weight: 600; }
  .who { margin: auto; text-align: center; line-height: 1.05; }
  .who i { display: block; font-style: normal; font-size: 7pt; }
  .who small { display: block; font-size: 6.5pt; }
  .who b { font-size: 20pt; font-weight: 650; letter-spacing: -0.02em; }
  .pl { font-size: 7pt; font-weight: 500; white-space: nowrap; }
  .bay.moved { background: #f6c945; color: #20242a; }
  .bay.empty .who { font-size: 8pt; opacity: 0.75; }
  .moves { display: flex; gap: 14mm; padding-top: 1mm; }
  .moves ul { margin: 0; padding: 0; list-style: none; columns: ${movers.length > 10 ? 2 : 1}; }
  .key { display: flex; align-items: center; gap: 2mm; margin: 0 0 3mm; font-size: 9pt; }
  .key::before { content: ""; width: 4mm; height: 4mm; background: #f6c945; border-radius: 0.6mm; }
  .list { break-before: page; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; align-items: start; margin: 3mm 0 7mm; }
  table { width: 100%; border-collapse: collapse; font-size: 10pt; }
  th { padding: 0 1.5mm 1.5mm; text-align: left; font-size: 8.5pt; font-weight: 500; color: #5a6069; }
  td { padding: 1.35mm 1.5mm; }
  tr { break-inside: avoid; }
  tr.first td { border-top: 0.2mm solid #b9bdc1; }
  .d { font-size: 11.5pt; font-weight: 650; }
  .p { white-space: nowrap; }
  .n { text-align: right; font-weight: 650; font-variant-numeric: tabular-nums; }
  tr.moved td:not(.d) { background: #fbe7a8; }
  .notes p { margin: 0 0 2mm; max-width: 165mm; }
</style></head><body>
  <header>
    <div><p class="site">${esc(kurumName)}</p><h1>${termYear} otopark yerleşimi</h1></div>
    <div class="when"><p>1 Ocak ${termYear} ile 31 Aralık ${termYear} arasında geçerlidir.</p>${draft ? '<p class="draft">Taslak, kesinleşmedi</p>' : ""}</div>
  </header>
  ${zones.map(lot).join("")}
  ${movers.length
    ? `<p class="key">Sarı yerler, bu yıl alanı değişen araçlardır.</p>
  <div class="moves">${moveList("Kapalıya girenler", movedIn)}${moveList("Açığa çıkanlar", movedOut)}</div>`
    : ""}
  <section class="list">
    <h2>Daire daire park yerleri</h2>
    <div class="cols">${table(lines.slice(0, half))}${table(lines.slice(half))}</div>
    <div class="notes">
      ${waiting.length
    ? `<h3>Kapalı otopark isteyip bu yıl sıra bekleyen daireler</h3><p>${waiting.map((w) => esc(w.blockName ? `${w.blockName} ${w.unitNo}` : w.unitNo)).join(", ")}</p>`
    : ""}
      <p>Lütfen aracınızı yalnızca size ayrılan yere bırakın.${showPlates ? " Plakanızda yanlışlık varsa site yönetimine bildirin." : ""}</p>
    </div>
  </section>
</body></html>`;
}
