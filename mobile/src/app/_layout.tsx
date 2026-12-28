import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router, Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { focusManager } from "@tanstack/react-query";
import { ApiError } from "../lib/api";
import { SessionProvider, useSession } from "../lib/session";
import { useColors } from "../ui/theme";

void SplashScreen.preventAutoHideAsync();

function Screens() {
  const { session, loading, isStaff, can } = useSession();
  const c = useColors();
  useEffect(() => {
    if (!loading) void SplashScreen.hideAsync();
  }, [loading]);
  // Giriş, çıkış ve oturumun sunucuda kapanması aynı yoldan doğru ana sayfaya gider.
  // Etki, ekran kilitleri (Protected) güncellendikten sonra çalışır.
  const pathname = usePathname();
  const home = !session ? "/giris" : !isStaff ? "/sakin" : can("report:finance") ? "/yonetim" : "/yonetim/talepler";
  useEffect(() => {
    if (!loading && pathname === "/") router.replace(home);
  }, [loading, pathname, home]);
  if (loading) return null;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: c.night },
        headerTintColor: "#FFFFFF",
        headerBackTitle: "Geri",
        contentStyle: { backgroundColor: c.bg },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Protected guard={!session}>
        <Stack.Screen name="giris" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !isStaff}>
        <Stack.Screen name="sakin" options={{ headerShown: false }} />
        <Stack.Screen name="talep-yeni" options={{ title: "Yeni talep" }} />
        <Stack.Screen name="talep/[id]" options={{ title: "Talep" }} />
        <Stack.Screen name="otopark" options={{ title: "Otopark" }} />
        <Stack.Screen name="kararlar" options={{ title: "Yönetim kararları" }} />
        <Stack.Screen name="hesap-sil" options={{ title: "Hesabı sil" }} />
      </Stack.Protected>
      <Stack.Protected guard={!!session && isStaff}>
        <Stack.Screen name="yonetim" options={{ headerShown: false }} />
        <Stack.Screen name="is/[id]" options={{ title: "Talep" }} />
        <Stack.Screen name="daire/[id]" options={{ title: "Sakin" }} />
        <Stack.Screen name="duyuru-yeni" options={{ title: "Duyuru yaz" }} />
        <Stack.Screen name="banka" options={{ title: "Banka ödemeleri" }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // Yetki ve doğrulama hataları yeniden denemekle düzelmez
            retry: (count, error) => count < 2 && (!(error instanceof ApiError) || error.status === 0 || error.status >= 500),
          },
        },
      }),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => sub.remove();
  }, []);
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>
        <StatusBar style="light" />
        <Screens />
      </SessionProvider>
    </QueryClientProvider>
  );
}
