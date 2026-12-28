import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { confirm } from "../lib/confirm";
import { date, money } from "../lib/format";
import { useBankPayments, useSiteQuery, useDashboard } from "../lib/staff";
import { Body, Button, Card, Empty, ErrorText, Heading, Row, Screen } from "../ui/kit";

const PROBLEM: Record<string, string> = {
  NO_OPEN_CHARGES: "Dairenin açık borcu yok",
  OVERPAYMENT_NOT_ALLOWED: "Ödeme, açık borçtan fazla",
  OLDER_THAN_DEBT: "Ödeme borçtan eski tarihli",
};

const newKey = () => `mobil-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export default function BankPayments() {
  const qc = useQueryClient();
  const query = useBankPayments();
  const units = useSiteQuery<Array<{ id: number; unitNo: string }> | { items: Array<{ id: number; unitNo: string }> }>(
    "units",
    (id) => `/sites/${id}/units?pageSize=200`,
  );
  // Bağlantı koparsa yeniden basınca aynı istek sayılsın, ödeme iki kez işlenmesin
  const [requestKey, setRequestKey] = useState(newKey);
  const [result, setResult] = useState<string | null>(null);
  const unitList = Array.isArray(units.data) ? units.data : (units.data?.items ?? []);
  const unitNo = new Map(unitList.map((u) => [u.id, u.unitNo]));
  const incoming = (query.data?.items ?? []).filter((t) => t.direction === "IN" && t.matchedUnitId);
  const ready = incoming.filter((t) => !t.approvalProblem);
  // Dairesi bulunamayan ya da elle bakılması gerekenler bu listede yer almaz
  const others = Math.max(0, (useDashboard().data?.pendingBankCount ?? 0) - incoming.length);
  const waiting = incoming.filter((t) => t.approvalProblem);
  const total = ready.reduce((sum, t) => sum + Math.round(Number(t.amount) * 100), 0) / 100;

  const approve = useMutation({
    mutationFn: () =>
      api<{ successCount: number; failedCount: number }>("/banking/bulk-collect", {
        headers: { "Idempotency-Key": requestKey },
        body: { transactionIds: ready.map((t) => t.id), strategy: "OLDEST_FIRST" },
      }),
    onSuccess: async (res) => {
      setRequestKey(newKey());
      setResult(
        `${res.successCount} ödeme onaylandı.${res.failedCount ? ` ${res.failedCount} ödeme işlenemedi, panelden bakın.` : ""}`,
      );
      await qc.invalidateQueries();
    },
  });
  const list = (items: typeof incoming) => (
    <Card>
      {items.map((t, i) => (
        <Row
          key={t.id}
          first={i === 0}
          title={`Daire ${unitNo.get(t.matchedUnitId!) ?? "?"}`}
          detail={[t.senderName, date(t.transactionDate.slice(0, 10)), t.approvalProblem ? PROBLEM[t.approvalProblem] : null]
            .filter(Boolean)
            .join(", ")}
          right={money(t.amount)}
        />
      ))}
    </Card>
  );

  return (
    <Screen query={query}>
      {result ? <Body>{result}</Body> : null}
      <ErrorText error={approve.error} />
      {ready.length ? (
        <>
          <Heading>Onaya hazır</Heading>
          {list(ready)}
          <Button
            title={`${ready.length} ödemeyi onayla`}
            busy={approve.isPending}
            onPress={() =>
              confirm(
                "Ödemeler onaylansın mı?",
                `${ready.length} ödeme, toplam ${money(total)} dairelerin borcundan düşülecek.`,
                "Onayla",
                () => approve.mutate(),
              )
            }
          />
        </>
      ) : (
        <Empty title="Onaya hazır ödeme yok" detail="Banka Excel'ini bilgisayardaki panelden yükleyin." />
      )}
      {waiting.length ? (
        <>
          <Heading>Panelden kontrol edilecek</Heading>
          {list(waiting)}
        </>
      ) : null}
      {others ? (
        <Body muted>{`${others} ödemenin dairesi belli değil. Bilgisayardaki panelden daire seçin.`}</Body>
      ) : null}
    </Screen>
  );
}
