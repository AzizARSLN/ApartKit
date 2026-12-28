import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { api } from "../../lib/api";
import { date, TICKET_CATEGORY, TICKET_STATUS } from "../../lib/format";
import { Badge, Body, Heading, Screen } from "../../ui/kit";
import { Reply, Thread, type Message } from "../../ui/Thread";

type Ticket = {
  id: number;
  title: string;
  category: string;
  description: string | null;
  status: string;
  createdAt: string;
  comments: Message[];
};

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["me", "ticket", id], queryFn: () => api<Ticket>(`/me/tickets/${id}`) });
  const reply = useMutation({
    mutationFn: (body: string) => api(`/me/tickets/${id}/comments`, { body: { body } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "ticket", id] }),
  });
  const t = query.data;
  return (
    <Screen query={query}>
      {t ? (
        <>
          <View style={{ gap: 8, alignItems: "flex-start" }}>
            <Badge {...(TICKET_STATUS[t.status] ?? { label: t.status, tone: "quiet" })} />
            <Heading>{t.title}</Heading>
            <Body muted>{`${TICKET_CATEGORY[t.category] ?? "Diğer"}, ${date(t.createdAt)}`}</Body>
            {t.description ? <Body>{t.description}</Body> : null}
          </View>
          <Thread messages={t.comments} />
          {t.status === "CLOSED" ? (
            <Body muted>Bu talep kapandı. Sorun sürüyorsa yeni talep açın.</Body>
          ) : (
            <Reply busy={reply.isPending} error={reply.error} onSend={(body, done) => reply.mutate(body, { onSuccess: done })} />
          )}
        </>
      ) : null}
    </Screen>
  );
}
