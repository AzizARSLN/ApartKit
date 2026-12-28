import { formatDateTr } from "../../components/ui";
import { unitLabel } from "../../lib/units";
import { ACTION_LABELS, AREA_LABELS, effectiveAction, type ParkingRequestRow, VEHICLE_LABELS, type ZoneType } from "./types";

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildRequestFormHtml(kurumName: string, req: ParkingRequestRow) {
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
    <tr><th>Daire No</th><td>${escapeHtml(unitLabel(req))}</td></tr>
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

export function buildRotationMinutesHtml(params: {
  kurumName: string;
  termYear: number;
  startUnitNo: string;
  outUnitNo?: string | null;
  decisionNo?: string | null;
  decisionDate?: string | null;
  draft: boolean;
  rows: Array<{
    spotNo: string;
    area: ZoneType;
    unitNo: string;
    blockName: string | null;
    plate: string | null;
    vehicleType: string;
    previousArea: string | null;
    rotationAction: string;
    note: string | null;
  }>;
}) {
  const { kurumName, termYear, startUnitNo, outUnitNo, decisionNo, decisionDate, draft, rows } = params;
  const bodyRows = rows
    .map(
      (r, idx) => `<tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(r.spotNo)}</strong></td>
        <td>${escapeHtml(AREA_LABELS[r.area] ?? r.area)}</td>
        <td>${escapeHtml(unitLabel(r))}</td>
        <td>${escapeHtml(r.plate ?? "—")}</td>
        <td>${escapeHtml(VEHICLE_LABELS[r.vehicleType] ?? r.vehicleType)}</td>
        <td>${escapeHtml(AREA_LABELS[r.previousArea ?? "NONE"] ?? "—")}</td>
        <td>${escapeHtml(ACTION_LABELS[effectiveAction(r)] ?? r.rotationAction)}</td>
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
  <h1>${escapeHtml(kurumName)} — ${termYear} YILI OTOPARK ROTASYON VE TAHSİS TUTANAĞI${draft ? " (TASLAK)" : ""}</h1>
  <div class="sub">
    Giriş sırası: Daire <strong>${escapeHtml(startUnitNo)}</strong> &nbsp;|&nbsp; Çıkış sırası: Daire <strong>${escapeHtml(outUnitNo ?? startUnitNo)}</strong>
    ${decisionNo ? ` &nbsp;|&nbsp; Karar No: <strong>${escapeHtml(decisionNo)}</strong>` : ""}
    ${decisionDate ? ` &nbsp;|&nbsp; Karar Tarihi: <strong>${escapeHtml(formatDateTr(decisionDate))}</strong>` : ""}
    &nbsp;|&nbsp; Düzenlenme Tarihi: <strong>${escapeHtml(new Date().toLocaleDateString("tr-TR"))}</strong>
  </div>
  <p>634 sayılı Kat Mülkiyeti Kanunu ve site yönetim planı uyarınca, kapalı ve açık otopark alanlarının adil ve dönüşümlü kullanımını sağlamak amacıyla kapalı otoparka giriş ${escapeHtml(startUnitNo)}, çıkış ${escapeHtml(outUnitNo ?? startUnitNo)} nolu daireden başlatılarak yıllık rotasyon ve talep değerlendirmesi yapılmış; oluşan yerleşim tablosu aşağıda imza altına alınmıştır.</p>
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
