import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import server from "../../server.json";

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? server.apiUrl;
const STORAGE_KEY = "dorukpark.session";

export type Session = {
  accessToken: string;
  refreshToken: string;
  user: { id: number; fullName: string; roles: string[]; permissions?: string[] };
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown = null,
  ) {
    super(message);
  }
}

let current: Session | null = null;
let onSignedOut: () => void = () => {};
let onRefreshed: (session: Session) => void = () => {};

export function setSessionHandlers(handlers: { signedOut: () => void; refreshed: (session: Session) => void }) {
  onSignedOut = handlers.signedOut;
  onRefreshed = handlers.refreshed;
}

export async function loadSession(): Promise<Session | null> {
  try {
    const raw =
      Platform.OS === "web" ? localStorage.getItem(STORAGE_KEY) : await SecureStore.getItemAsync(STORAGE_KEY);
    current = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    current = null;
  }
  return current;
}

export async function saveSession(session: Session | null): Promise<void> {
  current = session;
  // Yalnızca gereken alanlar: anahtarlık uzun değerleri reddedebilir
  const value = session
    ? JSON.stringify({
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        user: {
          id: session.user.id,
          fullName: session.user.fullName,
          roles: session.user.roles,
          permissions: session.user.permissions,
        },
      })
    : null;
  if (Platform.OS === "web") {
    if (value) localStorage.setItem(STORAGE_KEY, value);
    else localStorage.removeItem(STORAGE_KEY);
  } else if (value) await SecureStore.setItemAsync(STORAGE_KEY, value);
  else await SecureStore.deleteItemAsync(STORAGE_KEY);
}

async function send(path: string, method: string, body: unknown, headers: Record<string, string>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    return await fetch(API_URL + path, {
      method,
      signal: controller.signal,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(current ? { Authorization: `Bearer ${current.accessToken}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip yeniden deneyin.");
  } finally {
    clearTimeout(timer);
  }
}

let refreshing: Promise<boolean> | null = null;

/** Yenileme anahtarı tek kullanımlıktır; aynı anda gelen istekler tek yenilemeyi bekler. */
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const session = current;
    if (!session) return false;
    const res = await send("/auth/refresh", "POST", { refreshToken: session.refreshToken }, {});
    if (res.ok) {
      const tokens = (await res.json()) as Session;
      await saveSession({ ...session, ...tokens });
      onRefreshed(current!);
      return true;
    }
    if (res.status === 401) {
      await saveSession(null);
      onSignedOut();
    }
    return false;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const { method = options.body === undefined ? "GET" : "POST", body, headers = {} } = options;
  let res = await send(path, method, body, headers);
  if (res.status === 401 && current && !path.startsWith("/auth/") && (await refresh())) {
    res = await send(path, method, body, headers);
  }
  const data = (await res.json().catch(() => null)) as { code?: string; message?: string; details?: unknown } | null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.code ?? "HTTP", data?.message ?? "İşlem tamamlanamadı. Yeniden deneyin.", data?.details);
  }
  return data as T;
}
