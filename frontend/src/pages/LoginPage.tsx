import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { WindowGrid } from "../components/WindowGrid";
import { api, ApiError } from "../lib/api";
import { siteTitle } from "../lib/siteTitle";

type SiteChoice = { code: string; name: string };

export function LoginPage() {
  const { session, login, activate } = useAuth();
  const [params] = useSearchParams();
  const siteCode = params.get("site") ?? "";
  const [withCode, setWithCode] = useState(false);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [choices, setChoices] = useState<SiteChoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const siteQuery = useQuery({
    queryKey: ["public-site", siteCode],
    queryFn: () =>
      api<{ name: string | null }>(`/public/site${siteCode ? `?code=${encodeURIComponent(siteCode)}` : ""}`),
    staleTime: Infinity,
  });
  const siteName = siteQuery.data?.name ? siteTitle(siteQuery.data.name) : null;
  useEffect(() => {
    if (siteName) document.title = siteName;
  }, [siteName]);

  if (session) return <Navigate to="/dashboard" replace />;

  async function send(chosen?: string) {
    setLoading(true);
    setError(null);
    try {
      if (withCode) await activate(code, email, password);
      else await login(email, password, chosen ?? (siteName && siteCode ? siteCode : undefined));
    } catch (err) {
      if (err instanceof ApiError && err.code === "SITE_REQUIRED") {
        setChoices((err.details as { sites: SiteChoice[] }).sites);
      } else {
        setChoices([]);
        setError(err instanceof Error ? err.message : "Giriş yapılamadı.");
      }
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send();
  }

  return (
    <div className="login-page">
      <WindowGrid level={email.length + password.length} />
      <main className="login-sheet">
        <form onSubmit={onSubmit} className="login-form">
          <h1>{siteName ?? (siteQuery.isLoading ? "\u00a0" : "ApartKit")}</h1>
          {choices.length > 0 ? (
            <div className="space-y-3">
              <p>Hangi siteye gireceksiniz?</p>
              {choices.map((site) => (
                <button
                  key={site.code}
                  className="btn btn-ghost login-submit"
                  type="button"
                  disabled={loading}
                  onClick={() => void send(site.code)}
                >
                  {siteTitle(site.name)}
                </button>
              ))}
              <button className="link" type="button" onClick={() => setChoices([])}>
                Geri dön
              </button>
            </div>
          ) : (
            <>
              {withCode ? (
                <label className="login-field">
                  <span>Giriş kodu</span>
                  <input
                    className="input"
                    autoComplete="one-time-code"
                    autoFocus
                    required
                    maxLength={12}
                    placeholder="ABCD-2345"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                </label>
              ) : null}
              <label className="login-field">
                <span>E-posta veya cep telefonu</span>
                <input
                  className="input"
                  type="text"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoComplete="username"
                  autoFocus={!withCode}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="login-field">
                <span>{withCode ? "Yeni şifreniz (en az 8 karakter)" : "Şifre"}</span>
                <input
                  className="input"
                  type={showPassword ? "text" : "password"}
                  autoComplete={withCode ? "new-password" : "current-password"}
                  minLength={withCode ? 8 : undefined}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label className="login-show-password">
                <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
                Şifreyi göster
              </label>
              {error ? (
                <p className="text-sm text-[var(--danger)]" role="alert">
                  {error}
                </p>
              ) : null}
              <button className="btn login-submit" disabled={loading}>
                {loading ? "Bekleyin…" : withCode ? "Hesabımı aç" : "Giriş yap"}
              </button>
              <button
                className="link self-start"
                type="button"
                onClick={() => {
                  setWithCode(!withCode);
                  setPassword("");
                  setError(null);
                }}
              >
                {withCode ? "Zaten hesabım var" : "Kodum var"}
              </button>
            </>
          )}
        </form>
      </main>
    </div>
  );
}
