import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { api } from "../lib/api";
import { confirm } from "../lib/confirm";
import { useKurum } from "../lib/staff";
import { Body, Button, ErrorText, Field, Screen } from "../ui/kit";

export default function NewAnnouncement() {
  const qc = useQueryClient();
  const kurum = useKurum();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const send = useMutation({
    mutationFn: () =>
      api("/announcements", {
        body: { siteId: kurum.data!.siteId, title: title.trim(), body: body.trim(), status: "PUBLISHED" },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["announcements"] });
      router.replace("/yonetim/duyurular");
    },
  });
  return (
    <Screen query={kurum}>
      <Field label="Başlık" placeholder="Örneğin su kesintisi" value={title} onChangeText={setTitle} maxLength={255} />
      <Field label="Duyuru" value={body} onChangeText={setBody} multiline maxLength={20000} />
      <Body muted>Yayınlayınca uygulamayı kullanan bütün sakinler görür.</Body>
      <ErrorText error={send.error} />
      <Button
        title="Yayınla"
        disabled={!title.trim() || !body.trim()}
        busy={send.isPending}
        onPress={() => confirm("Duyuru yayınlansın mı?", title.trim(), "Yayınla", () => send.mutate())}
      />
    </Screen>
  );
}
