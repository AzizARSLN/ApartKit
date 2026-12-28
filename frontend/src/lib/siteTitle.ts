/** Kayıtta tamamı büyük harf yazılmış site ya da kişi adını okunur yazar: "DORUK PARK SİTESİ" → "Doruk Park Sitesi". */
export function siteTitle(name: string): string {
  const trimmed = name.trim();
  if (trimmed !== trimmed.toLocaleUpperCase("tr")) return trimmed;
  return trimmed
    .toLocaleLowerCase("tr")
    .replace(/(^|[\s-])(\p{L})/gu, (_m, gap: string, letter: string) => gap + letter.toLocaleUpperCase("tr"));
}
