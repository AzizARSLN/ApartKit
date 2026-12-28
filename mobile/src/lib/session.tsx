import { useQueryClient } from "@tanstack/react-query";
import { createContext, use, useCallback, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { api, loadSession, saveSession, setSignedOutHandler, type Session } from "./api";

type Value = {
  session: Session | null;
  loading: boolean;
  isStaff: boolean;
  signIn: (login: string, password: string) => Promise<void>;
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

  const clear = useCallback(() => {
    qc.clear();
    setSession(null);
  }, [qc]);

  useEffect(() => {
    setSignedOutHandler(clear);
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
    return {
      session,
      loading,
      isStaff: !!session?.user.roles.some((role) => role !== "OWNER" && role !== "RENTER"),
      signIn: async (login, password) =>
        start(await api<Session>("/auth/login", { body: { email: login.trim(), password } })),
      activate: async (code, login, password) =>
        start(await api<Session>("/auth/activate", { body: { code, login: login.trim(), password } })),
      signOut: async () => {
        // Sunucuya ulaşılamasa da telefondaki oturum kapanır
        if (session) await api("/auth/logout", { body: { refreshToken: session.refreshToken } }).catch(() => {});
        await saveSession(null);
        clear();
      },
    };
  }, [session, loading, qc, clear]);

  return <Context value={value}>{children}</Context>;
}
