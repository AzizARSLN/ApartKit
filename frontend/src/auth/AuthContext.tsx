import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { api, loadSession, saveSession, type AuthSession } from "../lib/api";

type AuthContextValue = {
  session: AuthSession | null;
  login: (email: string, password: string, siteCode?: string) => Promise<void>;
  activate: (code: string, login: string, password: string) => Promise<void>;
  logout: () => void;
  /** Sunucu her isteği ayrıca denetler; bu yalnızca açılamayacak sayfaları gizler */
  can: (permission: string) => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());

  const value = useMemo<AuthContextValue>(() => {
    const start = (result: AuthSession) => {
      if (result.user.roles.every((role) => role === "OWNER" || role === "RENTER")) {
        throw new Error("Bu ekran yönetim içindir. Sakin hesabınızla mobil uygulamadan girin.");
      }
      saveSession(result);
      setSession(result);
    };
    return {
      session,
      login: async (email, password, siteCode) =>
        start(
          await api<AuthSession>("/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password, siteCode }),
          }),
        ),
      activate: async (code, login, password) =>
        start(
          await api<AuthSession>("/auth/activate", {
            method: "POST",
            body: JSON.stringify({ code, login, password }),
          }),
        ),
      logout() {
        saveSession(null);
        setSession(null);
      },
      can: (permission) => session?.user.permissions?.includes(permission) ?? true,
    };
  }, [session]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("AuthProvider missing");
  return ctx;
}
