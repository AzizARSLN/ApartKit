import { useState } from "react";
import { PageHeader } from "../components/ui";
import { siteTitle } from "../lib/siteTitle";
import { useKurum } from "../lib/useSite";
import { ResidentAccounts } from "./accounts/ResidentAccounts";
import { StaffAccounts } from "./accounts/StaffAccounts";

export function AccountsPage() {
  const siteName = siteTitle(useKurum().data?.name ?? "");
  const [tab, setTab] = useState<"residents" | "staff">("residents");
  return (
    <div className="page">
      <PageHeader title="Giriş hesapları" />
      <div className="tabs is-page" role="group" aria-label="Hesap türü">
        <button type="button" aria-pressed={tab === "residents"} onClick={() => setTab("residents")}>
          Sakinler
        </button>
        <button type="button" aria-pressed={tab === "staff"} onClick={() => setTab("staff")}>
          Yönetim ekibi
        </button>
      </div>
      {tab === "residents" ? <ResidentAccounts siteName={siteName} /> : <StaffAccounts siteName={siteName} />}
    </div>
  );
}
