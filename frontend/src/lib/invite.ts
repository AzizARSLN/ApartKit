import { formatDateTr } from "../components/ui";

export type Invite = { code: string; expiresAt: string };

export function residentInviteMessage(siteName: string, fullName: string, invite: Invite): string {
  return `Merhaba ${fullName}, ${siteName} uygulamasına giriş kodunuz: ${invite.code}. Kod ${formatDateTr(
    invite.expiresAt,
  )} tarihine kadar geçerli. Uygulamada "Kodum var" seçeneğine dokunup kendi şifrenizi belirleyin.`;
}

export function staffInviteMessage(siteName: string, fullName: string, invite: Invite): string {
  return `Merhaba ${fullName}, ${siteName} yönetim paneli için giriş kodunuz: ${invite.code}. Kod ${formatDateTr(
    invite.expiresAt,
  )} tarihine kadar geçerli. ${window.location.origin}/login adresinde "Kodum var" seçeneğine basıp şifrenizi belirleyin.`;
}

/** Pano yalnızca https'te çalışır; panel http'den açılıyorsa metin elle kopyalanır. */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  window.prompt("Mesajı kopyalayın", text);
  return false;
}
