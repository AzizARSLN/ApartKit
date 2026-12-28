import { useState } from "react";
import { View } from "react-native";
import { date } from "../lib/format";
import { Body, Button, ErrorText, Field } from "./kit";
import { LIT, useColors } from "./theme";

export type Message = { id: number; body: string; createdAt: string; mine: boolean; author?: string };

/** Sakin ile yönetim arasındaki yazışma */
export function Thread({ messages }: { messages: Message[] }) {
  const c = useColors();
  return messages.map((m) => (
    <View
      key={m.id}
      style={{
        alignSelf: m.mine ? "flex-end" : "flex-start",
        maxWidth: "88%",
        borderRadius: 12,
        padding: 12,
        gap: 4,
        backgroundColor: m.mine ? LIT : c.card,
        borderWidth: m.mine ? 0 : 1,
        borderColor: c.line,
      }}
    >
      <Body style={m.mine ? { color: "#17161F" } : undefined}>{m.body}</Body>
      <Body style={{ fontSize: 13, lineHeight: 18, color: m.mine ? "#5C523A" : c.muted }}>
        {[m.author, date(m.createdAt)].filter(Boolean).join(", ")}
      </Body>
    </View>
  ));
}

export function Reply({ busy, error, onSend }: { busy: boolean; error: Error | null; onSend: (body: string, done: () => void) => void }) {
  const [body, setBody] = useState("");
  return (
    <>
      <Field label="Yanıt yazın" value={body} onChangeText={setBody} multiline maxLength={5000} />
      <ErrorText error={error} />
      <Button title="Gönder" disabled={!body.trim()} busy={busy} onPress={() => onSend(body.trim(), () => setBody(""))} />
    </>
  );
}
