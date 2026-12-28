import { formatDateTr } from "../../components/ui";

export type IssuedInvite = { personId: number; unitNo: string; fullName: string; code: string; expiresAt: string };

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Kesilip dairelere dağıtılan giriş kâğıtları. A4'e 8 kâğıt sığar. */
export function buildSlipsHtml(siteName: string, invites: IssuedInvite[]): string {
  const slips = invites
    .map(
      (i) => `<section>
  <header><b>Daire ${escapeHtml(i.unitNo)}</b><span>${escapeHtml(siteName)}</span></header>
  <p class="name">${escapeHtml(i.fullName)}</p>
  <p class="code">${escapeHtml(i.code)}</p>
  <ol><li>Telefonunuzda site uygulamasını açın.</li><li>“Kodum var”a dokunup bu kodu yazın.</li><li>Cep telefonunuzu ve kendi şifrenizi girin.</li></ol>
  <p class="end">Kod size özeldir, ${escapeHtml(formatDateTr(i.expiresAt))} tarihine kadar bir kez kullanılır.</p>
</section>`,
    )
    .join("");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Giriş kodları</title><style>
  @page { size: A4; margin: 10mm; }
  body { margin: 0; font-family: Arial, sans-serif; color: #111; display: grid; grid-template-columns: 1fr 1fr; }
  section { box-sizing: border-box; height: 68mm; padding: 6mm; border: 1px dashed #999; break-inside: avoid; overflow: hidden; }
  header { display: flex; justify-content: space-between; align-items: baseline; gap: 4mm; font-size: 10pt; }
  header b { font-size: 14pt; white-space: nowrap; }
  p { margin: 0; }
  .name { margin-top: 1mm; font-size: 11pt; }
  .code { margin: 3mm 0; font: 700 21pt "Courier New", monospace; }
  ol { margin: 0 0 2mm; padding-left: 5mm; font-size: 9.5pt; line-height: 1.4; }
  .end { font-size: 8.5pt; color: #444; }
</style></head><body>${slips}</body></html>`;
}
