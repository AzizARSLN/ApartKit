import { router } from "expo-router";
import { useState } from "react";
import { date, TICKET_STATUS } from "../../lib/format";
import { useTickets } from "../../lib/staff";
import { Badge, Card, Choice, Empty, Row, Screen } from "../../ui/kit";

export default function StaffTickets() {
  const query = useTickets();
  const [view, setView] = useState<"open" | "done">("open");
  const items = (query.data ?? []).filter((t) => (t.status === "OPEN" || t.status === "IN_PROGRESS") === (view === "open"));
  return (
    <Screen query={query}>
      <Choice
        options={[
          { value: "open", label: "Bekleyen" },
          { value: "done", label: "Biten" },
        ]}
        value={view}
        onChange={setView}
      />
      {items.length ? (
        <Card>
          {items.map((t, i) => (
            <Row
              key={t.id}
              first={i === 0}
              title={t.title}
              detail={[t.unitNo ? `Daire ${t.unitNo}` : null, date(t.createdAt)].filter(Boolean).join(", ")}
              right={<Badge {...(TICKET_STATUS[t.status] ?? { label: t.status, tone: "quiet" })} />}
              onPress={() => router.push({ pathname: "/is/[id]", params: { id: t.id } })}
            />
          ))}
        </Card>
      ) : (
        <Empty title={view === "open" ? "Bekleyen talep yok" : "Biten talep yok"} />
      )}
    </Screen>
  );
}
