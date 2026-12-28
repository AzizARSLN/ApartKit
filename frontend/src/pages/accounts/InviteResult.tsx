import { useState } from "react";
import { copyText } from "../../lib/invite";

export function InviteResult({ title, code, message }: { title: string; code: string; message: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="surface p-5 space-y-2" aria-live="polite">
      <h2 className="text-lg">{title}</h2>
      <p className="invite-code">{code}</p>
      <p className="muted text-sm">Kod yalnızca şimdi görünür. Mesajı kopyalayıp kişiye gönderin.</p>
      <button className="btn btn-sm" type="button" onClick={() => void copyText(message).then(setCopied)}>
        {copied ? "Kopyalandı" : "Mesajı kopyala"}
      </button>
    </section>
  );
}
