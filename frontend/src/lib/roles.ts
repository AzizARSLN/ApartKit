export const STAFF_ROLES = [
  { value: "TENANT_ADMIN", label: "Tam yetkili", hint: "Bütün işlemler ve kurum ayarları" },
  { value: "SITE_MANAGER", label: "Site yöneticisi", hint: "Bütün işlemler, kurum ayarları dışında" },
  { value: "ACCOUNTANT", label: "Muhasebe", hint: "Aidat, tahsilat, banka, gider ve raporlar" },
  { value: "BOARD_MEMBER", label: "Yönetim kurulu", hint: "Kayıtları görür, talepleri ve duyuruları yönetir" },
  { value: "AUDITOR", label: "Denetçi", hint: "Kayıtları ve raporları yalnızca görür" },
  { value: "EMPLOYEE", label: "Site görevlisi", hint: "Yalnızca talepler" },
];

const LABELS: Record<string, string> = {
  ...Object.fromEntries(STAFF_ROLES.map((r) => [r.value, r.label])),
  SUPER_ADMIN: "Sistem sahibi",
  OWNER: "Kat maliki",
  RENTER: "Kiracı",
};

export function roleLabels(roles: string[]): string {
  return roles.map((role) => LABELS[role] ?? role).join(", ");
}
