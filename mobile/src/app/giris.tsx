import { useMutation, useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { Button, ErrorText, Field, Heading } from "../ui/kit";
import { Skyline } from "../ui/Skyline";
import { useColors } from "../ui/theme";

export default function SignIn() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { signIn, activate } = useSession();
  const [withCode, setWithCode] = useState(false);
  const [code, setCode] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const site = useQuery({
    queryKey: ["public-site"],
    queryFn: () => api<{ name: string | null }>("/public/site"),
  });
  const submit = useMutation({
    mutationFn: (siteCode?: string) =>
      withCode ? activate(code, login, password) : signIn(login, password, siteCode),
  });
  // Aynı telefon birden çok sitede kayıtlıysa sunucu, şifre doğruysa sitelerin adını verir
  const choices =
    submit.error instanceof ApiError && submit.error.code === "SITE_REQUIRED"
      ? (submit.error.details as { sites: { code: string; name: string }[] }).sites
      : [];
  const ready = login.trim().length > 4 && password.length >= 8 && (!withCode || code.replace(/\W/g, "").length === 8);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: c.night }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <View style={[s.top, { paddingTop: insets.top + 36 }]}>
          <Skyline size={150} />
          <Text accessibilityRole="header" style={s.name}>
            {site.data?.name ?? Constants.expoConfig?.name}
          </Text>
        </View>
        <View style={[s.sheet, { backgroundColor: c.bg, paddingBottom: insets.bottom + 28 }]}>
          {choices.length ? (
            <>
              <Heading>Hangi siteye gireceksiniz?</Heading>
              {choices.map((choice) => (
                <Button key={choice.code} title={choice.name} onPress={() => submit.mutate(choice.code)} />
              ))}
              <Button kind="quiet" title="Geri dön" onPress={() => submit.reset()} />
            </>
          ) : (
            <>
              {withCode ? (
                <Field
                  label="Giriş kodu"
                  hint="Yöneticinizin verdiği 8 haneli kod"
                  value={code}
                  onChangeText={setCode}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={12}
                />
              ) : null}
              <Field
                label="Cep telefonu veya e-posta"
                value={login}
                onChangeText={setLogin}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                keyboardType="email-address"
              />
              <Field
                label={withCode ? "Yeni şifreniz" : "Şifre"}
                hint={withCode ? "En az 8 karakter" : undefined}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete={withCode ? "new-password" : "current-password"}
                textContentType={withCode ? "newPassword" : "password"}
                onSubmitEditing={() => ready && submit.mutate(undefined)}
              />
              <ErrorText error={submit.error} />
              <Button
                title={withCode ? "Hesabımı aç" : "Giriş yap"}
                disabled={!ready}
                busy={submit.isPending}
                onPress={() => submit.mutate(undefined)}
              />
              <Button
                kind="quiet"
                title={withCode ? "Zaten hesabım var" : "Kodum var"}
                onPress={() => {
                  submit.reset();
                  setPassword("");
                  setWithCode(!withCode);
                }}
              />
              <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20 }}>
                {withCode
                  ? "Kodunuz yoksa site yönetiminden isteyin."
                  : "İlk kez giriyorsanız ya da şifrenizi unuttuysanız yönetimden kod alıp “Kodum var”a dokunun."}
              </Text>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  top: { alignItems: "flex-start", gap: 24, paddingHorizontal: 24, paddingBottom: 32, width: "100%", maxWidth: 520, alignSelf: "center" },
  name: { color: "#FFFFFF", fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.4 },
  sheet: {
    flexGrow: 1,
    gap: 18,
    padding: 24,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
});
