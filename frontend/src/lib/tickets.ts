export type Ticket = {
  id: number;
  unitId: number | null;
  unitNo: string | null;
  title: string;
  category: string;
  description: string | null;
  status: string;
  priority: string;
  assignedEmployeeId: number | null;
  createdAt: string;
  /** Sakin mobil uygulamadan açtı; yazılan yanıtı görebilir */
  fromResident: boolean;
  createdByName: string | null;
  commentCount: number;
};

export const STATUSES = [
  { value: "OPEN", label: "Açık" },
  { value: "IN_PROGRESS", label: "İşlemde" },
  { value: "RESOLVED", label: "Çözüldü" },
  { value: "CLOSED", label: "Kapalı" },
];

export const PRIORITIES = [
  { value: "LOW", label: "Düşük" },
  { value: "NORMAL", label: "Normal" },
  { value: "HIGH", label: "Yüksek" },
  { value: "URGENT", label: "Acil" },
];

export const CATEGORIES = [
  { value: "FAULT", label: "Arıza" },
  { value: "CLEANING", label: "Temizlik" },
  { value: "SECURITY", label: "Güvenlik" },
  { value: "PARKING", label: "Otopark" },
  { value: "NOISE", label: "Gürültü" },
  { value: "FINANCE", label: "Aidat ve ödeme" },
  { value: "GENERAL", label: "Diğer" },
];

export function labelOf(list: Array<{ value: string; label: string }>, value: string): string {
  return list.find((item) => item.value === value)?.label ?? "Diğer";
}

const isWaiting = (t: Ticket) => t.status === "OPEN" || t.status === "IN_PROGRESS";
const weight = (t: Ticket) => ["LOW", "NORMAL", "HIGH", "URGENT"].indexOf(t.priority);

/** Bekleyenler önce: acil olan, sonra en uzun bekleyen. Bitenlerde en yeni üstte. */
export function sortTickets(list: Ticket[]): Ticket[] {
  return [...list].sort((a, b) => {
    if (isWaiting(a) !== isWaiting(b)) return isWaiting(a) ? -1 : 1;
    if (!isWaiting(a)) return b.createdAt.localeCompare(a.createdAt);
    return weight(b) - weight(a) || a.createdAt.localeCompare(b.createdAt);
  });
}

export function filterTickets(list: Ticket[], status: string, search: string): Ticket[] {
  const needle = search.trim().toLocaleLowerCase("tr");
  return list.filter(
    (t) =>
      (!status || t.status === status) &&
      (!needle ||
        [t.title, t.description, t.createdByName, t.unitNo && `daire ${t.unitNo}`].some((text) =>
          text?.toLocaleLowerCase("tr").includes(needle),
        )),
  );
}

/** Takvim gününe göre: "bugün", "dün", "5 gün önce" */
export function ageText(createdAt: string, now = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(new Date(createdAt))) / 86_400_000);
  if (days <= 0) return "bugün";
  if (days === 1) return "dün";
  if (days < 60) return `${days} gün önce`;
  return `${Math.floor(days / 30)} ay önce`;
}
