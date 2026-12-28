import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api } from "../../lib/api";
import { date, TICKET_CATEGORY, TICKET_STATUS } from "../../lib/format";
import { useTickets } from "../../lib/staff";
import { Body, Choice, Empty, ErrorText, Heading, Screen } from "../../ui/kit";
import { Reply, Thread } from "../../ui/Thread";

type Comment = { id: number; body: string; isPublic: boolean; createdAt: string; authorName: string | null };

export default function StaffTicket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const query = useTickets();
  const ticket = query.data?.find((t) => t.id === Number(id));
  const comments = useQuery({ queryKey: ["comments", id], queryFn: () => api<Comment[]>(`/tickets/${id}/comments`) });
  const [audience, setAudience] = useState<"resident" | "staff">("resident");
  const setStatus = useMutation({
    mutationFn: (status: string) => api(`/tickets/${id}`, { method: "PATCH", body: { status } }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["tickets"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]),
  });
  const isPublic = !!ticket?.fromResident && audience === "resident";
  const reply = useMutation({
    mutationFn: (body: string) => api(`/tickets/${id}/comments`, { body: { body, isPublic } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["comments", id] }),
  });
  return (
    <Screen query={query}>
      {ticket ? (
        <>
          <View style={{ gap: 6 }}>
            <Heading>{ticket.title}</Heading>
            <Body muted>
              {[
                ticket.unitNo ? `Daire ${ticket.unitNo}` : null,
                ticket.fromResident ? ticket.createdByName : null,
                TICKET_CATEGORY[ticket.category],
                date(ticket.createdAt),
              ]
                .filter(Boolean)
                .join(", ")}
            </Body>
            {ticket.description ? <Body>{ticket.description}</Body> : null}
          </View>
          <Choice
            label="Durum"
            options={Object.entries(TICKET_STATUS).map(([value, x]) => ({ value, label: x.label }))}
            value={setStatus.isPending ? setStatus.variables : ticket.status}
            onChange={(status) => status !== ticket.status && setStatus.mutate(status)}
          />
          <ErrorText error={setStatus.error ?? comments.error} />
          <Thread
            messages={(comments.data ?? []).map((m) => ({
              ...m,
              // Yönetimin yazdıkları sağda; sakinin yazdıkları solda
              mine: !ticket.fromResident || m.authorName !== ticket.createdByName,
              author: `${m.authorName ?? "Yönetim"}${ticket.fromResident && !m.isPublic ? " (yalnızca yönetim görür)" : ""}`,
            }))}
          />
          {ticket.fromResident ? (
            <Choice
              label="Kim görsün"
              options={[
                { value: "resident", label: "Sakin de görsün" },
                { value: "staff", label: "Yalnızca yönetim" },
              ]}
              value={audience}
              onChange={setAudience}
            />
          ) : null}
          <Reply busy={reply.isPending} error={reply.error} onSend={(body, done) => reply.mutate(body, { onSuccess: done })} />
        </>
      ) : (
        <Empty title="Talep bulunamadı" />
      )}
    </Screen>
  );
}
