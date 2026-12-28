import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { api } from "../lib/api";
import { TICKET_CATEGORY } from "../lib/format";
import { useSummary, useUnitChoice } from "../lib/resident";
import { Button, Choice, ErrorText, Field, Screen } from "../ui/kit";

export default function NewTicket() {
  const qc = useQueryClient();
  const summary = useSummary();
  const { unit, setId } = useUnitChoice(summary.data?.units);
  const [category, setCategory] = useState("FAULT");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const send = useMutation({
    mutationFn: () =>
      api("/me/tickets", {
        body: { unitId: unit!.id, category, title: title.trim(), description: description.trim() || undefined },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["me"] });
      router.replace("/sakin/talepler");
    },
  });
  return (
    <Screen query={summary}>
      {summary.data && summary.data.units.length > 1 && unit ? (
        <Choice
          label="Daire"
          options={summary.data.units.map((u) => ({ value: u.id, label: `Daire ${u.unitNo}` }))}
          value={unit.id}
          onChange={setId}
        />
      ) : null}
      <Choice
        label="Konu"
        options={Object.entries(TICKET_CATEGORY).map(([value, label]) => ({ value, label }))}
        value={category}
        onChange={setCategory}
      />
      <Field label="Kısa başlık" placeholder="Örneğin asansör ses yapıyor" value={title} onChangeText={setTitle} maxLength={255} />
      <Field label="Ayrıntı (isteğe bağlı)" value={description} onChangeText={setDescription} multiline maxLength={5000} />
      <ErrorText error={send.error} />
      <Button title="Talebi gönder" disabled={title.trim().length < 3} busy={send.isPending} onPress={() => send.mutate()} />
    </Screen>
  );
}
