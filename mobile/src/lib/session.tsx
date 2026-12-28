import { useQueryClient } from "@tanstack/react-query";
import { createContext, use, useCallback, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { api, loadSession, saveSession, setSessionHandlers, type Session } from "./api";

type Value = {
  session: Session | null;
  loading: boolean;
  /** Yönetim ekranları açık mı */
  isStaff: boolean;
  /** Hem sakin hem görevli olan kişi iki ekran arasında geçebilir */
  hasBothViews: boolean;
  showResidentView: (on: boolean) => void;
  can: (permission: string) => boolean;
  signIn: (login: string, password: string, siteCode?: string) => Promise<void>;
  activate: (code: string, login: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const Context = createContext<Value | null>(null);

export function useSession(): Value {
  const value = use(Context);
  if (!value) throw new Error("SessionProvider eksik");
  return value;
}

export function SessionProvider({ children }: PropsWithChildren) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const [asResident, setAsResident] = useState(false);

  const clear = useCallback(() => {
    qc.clear();
    setSession(null);
    setAsResident(false);
  }, [qc]);

  useEffect(() => {
    // Yenilemede gelen yetkiler ekrana da yansır (görev verildi, görev bitti)
    setSessionHandlers({ signedOut: clear, refreshed: setSession });
    void loadSession()
      .then(setSession)
      .finally(() => setLoading(false));
  }, [clear]);

  const value = useMemo<Value>(() => {
    const start = async (next: Session) => {
      await saveSession(next);
      qc.clear();
      setSession(next);
    };
    const isResidentRole = (role: string) => role === "OWNER" || role === "RENTER";
    const roles = session?.user.roles ?? [];
    const staff = roles.some((role) => !isResidentRole(role));
    const hasBothViews = staff && roles.some(isResidentRole);
    return {
      session,
      loading,
      isStaff: staff && !(hasBothViews && asResident),
      hasBothViews,
      showResidentView: setAsResident,
      can: (permission) => session?.user.permissions?.includes(permission) ?? true,
      signIn: async (login, password, siteCode) =>
        start(await api<Session>("/auth/login", { body: { email: login.trim(), password, siteCode } })),
      activate: async (code, login, password) =>
        start(await api<Session>("/auth/activate", { body: { code, login: login.trim(), password } })),
      signOut: async () => {
        // Sunucuya ulaşılamasa da telefondaki oturum kapanır
        if (session) await api("/auth/logout", { body: { refreshToken: session.refreshToken } }).catch(() => {});
        await saveSession(null);
        clear();
      },
    };
  }, [session, loading, asResident, qc, clear]);

  return <Context value={value}>{children}</Context>;
}
