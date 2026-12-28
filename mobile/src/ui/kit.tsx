import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { useState, type ComponentProps, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LIT, useColors } from "./theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

type Query = { isLoading: boolean; isRefetching: boolean; error: Error | null; data: unknown; refetch: () => unknown };

/** Kaydırılan sayfa: aşağı çekince yenilenir, ilk yükleme ve hata durumunu kendisi gösterir. */
export function Screen({ query, header, children }: { query?: Query; header?: ReactNode; children?: ReactNode }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const blocked = query && query.data === undefined;
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: c.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        refreshControl={
          query ? (
            <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={c.muted} />
          ) : undefined
        }
      >
        {header}
        <View style={s.body}>
          {blocked && query.isLoading ? <ActivityIndicator color={c.muted} style={{ marginTop: 48 }} /> : null}
          {query?.error ? (
            <View style={{ gap: 12, marginBottom: 16 }}>
              <ErrorText error={query.error} />
              <Button title="Yeniden dene" kind="quiet" onPress={() => void query.refetch()} />
            </View>
          ) : null}
          {blocked ? null : children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <Text accessibilityRole="header" style={[s.heading, { color: c.ink }]}>
      {children}
    </Text>
  );
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: object }) {
  const c = useColors();
  return <Text style={[s.text, { color: muted ? c.muted : c.ink }, style]}>{children}</Text>;
}

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  const c = useColors();
  return <View style={[s.card, { backgroundColor: c.card, borderColor: c.line }, style]}>{children}</View>;
}

/** Liste satırı; onPress verilirse dokunulabilir olur ve ok gösterir. */
export function Row({
  title,
  detail,
  right,
  icon,
  onPress,
  first,
}: {
  title: string;
  detail?: string;
  right?: ReactNode;
  icon?: IconName;
  onPress?: () => void;
  first?: boolean;
}) {
  const c = useColors();
  const content = (
    <>
      {icon ? <Ionicons name={icon} size={22} color={c.muted} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.rowTitle, { color: c.ink }]}>{title}</Text>
        {detail ? <Text style={[s.small, { color: c.muted }]}>{detail}</Text> : null}
      </View>
      {typeof right === "string" ? <Text style={[s.rowTitle, s.num, { color: c.ink }]}>{right}</Text> : right}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={c.muted} /> : null}
    </>
  );
  const style = [s.row, first ? null : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }];
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [...style, { opacity: pressed ? 0.55 : 1 }]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={style}>{content}</View>
  );
}

export function Button({
  title,
  onPress,
  kind = "primary",
  busy,
  disabled,
  icon,
}: {
  title: string;
  onPress: () => void;
  kind?: "primary" | "quiet" | "danger";
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
}) {
  const c = useColors();
  const color = kind === "primary" ? c.onAccent : kind === "danger" ? c.danger : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        kind === "primary" ? { backgroundColor: c.accent } : { borderWidth: 1, borderColor: c.line },
        { opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={18} color={color} /> : null}
          <Text style={[s.buttonText, { color }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...input }: TextInputProps & { label: string; hint?: string }) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={[s.label, { color: c.ink }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.muted}
        {...input}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          s.input,
          { color: c.ink, backgroundColor: c.field, borderColor: focused ? c.accent : c.line },
          input.multiline ? { minHeight: 110, textAlignVertical: "top", paddingTop: 12 } : null,
        ]}
      />
      {hint ? <Text style={[s.small, { color: c.muted }]}>{hint}</Text> : null}
    </View>
  );
}

/** Tek seçimli düğme grubu */
export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label?: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const c = useColors();
  return (
    <View style={{ gap: 8 }}>
      {label ? <Text style={[s.label, { color: c.ink }]}>{label}</Text> : null}
      <View accessibilityRole="radiogroup" style={s.choices}>
        {options.map((option) => {
          const on = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onChange(option.value)}
              style={[
                s.choice,
                { borderColor: on ? c.night : c.line, backgroundColor: on ? LIT : c.card },
              ]}
            >
              <Text style={[s.choiceText, { color: on ? "#17161F" : c.ink }]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Badge({ label, tone }: { label: string; tone: "ok" | "wait" | "quiet" }) {
  const c = useColors();
  const [bg, fg] = { ok: [c.okBg, c.ok], wait: [c.waitBg, c.wait], quiet: [c.quietBg, c.muted] }[tone];
  return <Text style={[s.badge, { backgroundColor: bg, color: fg }]}>{label}</Text>;
}

export function ErrorText({ error }: { error: Error | null }) {
  const c = useColors();
  return error ? (
    <Text accessibilityRole="alert" style={[s.text, { color: c.danger }]}>
      {error.message}
    </Text>
  ) : null;
}

export function Empty({ title, detail }: { title: string; detail?: string }) {
  const c = useColors();
  return (
    <View style={{ paddingVertical: 28, gap: 4 }}>
      <Text style={[s.rowTitle, { color: c.ink }]}>{title}</Text>
      {detail ? <Text style={[s.text, { color: c.muted }]}>{detail}</Text> : null}
    </View>
  );
}

/** Dokununca kopyalanan bilgi: IBAN, açıklama, giriş kodu */
export function CopyRow({ label, value, copy, first }: { label: string; value: string; copy?: string; first?: boolean }) {
  const c = useColors();
  const [done, setDone] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}, kopyala`}
      onPress={async () => {
        await Clipboard.setStringAsync(copy ?? value);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
      style={({ pressed }) => [
        s.row,
        first ? null : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line },
        { opacity: pressed ? 0.55 : 1 },
      ]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.small, { color: c.muted }]}>{label}</Text>
        <Text style={[s.rowTitle, s.num, { color: c.ink }]}>{value}</Text>
      </View>
      <Text style={[s.small, { color: done ? c.ok : c.accent, fontWeight: "600" }]}>{done ? "Kopyalandı" : "Kopyala"}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  body: { padding: 20, gap: 16, width: "100%", maxWidth: 640, alignSelf: "center" },
  heading: { fontSize: 19, fontWeight: "700", marginTop: 8, letterSpacing: -0.2 },
  text: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 14, lineHeight: 19 },
  label: { fontSize: 15, fontWeight: "600" },
  num: { fontVariant: ["tabular-nums"] },
  card: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 11 },
  rowTitle: { fontSize: 16, fontWeight: "600", lineHeight: 21 },
  button: {
    minHeight: 50,
    borderRadius: 10,
    paddingHorizontal: 18,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontSize: 16, fontWeight: "600" },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { minHeight: 44, borderWidth: 1, borderRadius: 7, paddingHorizontal: 14, justifyContent: "center" },
  choiceText: { fontSize: 15, fontWeight: "600" },
  badge: {
    fontSize: 13,
    fontWeight: "600",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    overflow: "hidden",
  },
});
