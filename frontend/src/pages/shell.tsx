import {
  Banknote,
  BarChart3,
  Building2,
  Car,
  Fuel,
  Gavel,
  History,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings,
  Sun,
  UserCog,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { siteTitle } from "../lib/siteTitle";
import { useKurum } from "../lib/useSite";

type NavItem = { to: string; label: string; icon: LucideIcon; permission?: string; superAdmin?: boolean };
type Section = { key: string; label: string; icon: LucideIcon; items: NavItem[] };

const sections: Section[] = [
  {
    key: "home",
    label: "Özet",
    icon: LayoutDashboard,
    items: [{ to: "/dashboard", label: "Özet", icon: LayoutDashboard, permission: "report:finance" }],
  },
  {
    key: "finance",
    label: "Finans",
    icon: Wallet,
    items: [
      { to: "/finance/charges", label: "Aidat ve tahakkuk", icon: Receipt, permission: "charge:preview" },
      { to: "/finance/bank", label: "Banka mutabakatı", icon: Landmark, permission: "banking:import" },
      { to: "/finance/payments", label: "Tahsilatlar", icon: Banknote, permission: "report:finance" },
      { to: "/finance/expenses", label: "Giderler", icon: Wallet, permission: "expense:write" },
      { to: "/finance/reports", label: "Raporlar", icon: BarChart3, permission: "report:finance" },
    ],
  },
  {
    key: "site",
    label: "Site",
    icon: Building2,
    items: [
      { to: "/management/units", label: "Daireler", icon: Building2, permission: "unit:read" },
      { to: "/management/residents", label: "Sakinler", icon: Users, permission: "person:read" },
      { to: "/management/accounts", label: "Giriş hesapları", icon: KeyRound, permission: "user:manage" },
      { to: "/management/employees", label: "Personel", icon: UserCog, permission: "employee:manage" },
    ],
  },
  {
    key: "operations",
    label: "İşler",
    icon: Wrench,
    items: [
      { to: "/operations/tickets", label: "Talepler", icon: Wrench, permission: "ticket:manage" },
      { to: "/operations/parking", label: "Otopark", icon: Car },
      { to: "/operations/fuel", label: "Yakıt", icon: Fuel },
      { to: "/communication/announcements", label: "Duyurular", icon: Megaphone },
      { to: "/communication/decisions", label: "Karar defteri", icon: Gavel },
    ],
  },
  {
    key: "settings",
    label: "Ayarlar",
    icon: Settings,
    items: [
      { to: "/settings", label: "Kurum", icon: Settings, permission: "tenant:write" },
      { to: "/settings/sites", label: "Siteler", icon: Building2, superAdmin: true },
      { to: "/settings/audit", label: "İşlem geçmişi", icon: History, permission: "audit:read" },
    ],
  },
];

/** Hesabın yetkisiyle açılabilen sayfalar; hiç sayfası kalmayan bölüm görünmez. */
function allowedSections(can: (permission: string) => boolean, superAdmin: boolean): Section[] {
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => (i.superAdmin ? superAdmin : !i.permission || can(i.permission))) }))
    .filter((s) => s.items.length > 0);
}

const THEME_KEY = "apartkit.theme";
const SIDEBAR_KEY = "apartkit.sidebarCollapsed";

function initialTheme(): "light" | "dark" {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Tarayıcı depolaması kapalıysa sistem tercihi kullanılır.
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function useTheme() {
  const [theme, setTheme] = useState(initialTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Tercih yalnızca bu oturumda geçerli kalır.
    }
  }, [theme]);
  return { theme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") };
}

export function AppLayout() {
  const { session, logout, can } = useAuth();
  const location = useLocation();
  const { theme, toggle } = useTheme();
  const kurumQuery = useKurum();
  const [panelOpen, setPanelOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== "1";
    } catch {
      return true;
    }
  });
  // Bölüme dönünce o bölümde en son bakılan sayfa açılsın
  const [lastVisited, setLastVisited] = useState<Record<string, string>>({});
  const visible = allowedSections(can, !!session?.user.roles.includes("SUPER_ADMIN"));
  const found = visible.find((s) => s.items.some((i) => i.to === location.pathname));
  const current = found ?? visible[0];
  useEffect(() => {
    setLastVisited((prev) =>
      prev[current.key] === location.pathname ? prev : { ...prev, [current.key]: location.pathname },
    );
  }, [current.key, location.pathname]);

  const showPanel = (open: boolean) => {
    setPanelOpen(open);
    try {
      localStorage.setItem(SIDEBAR_KEY, open ? "0" : "1");
    } catch {
      // Depolama kapalıysa yalnızca bu oturumda geçerli kalır.
    }
    // Basılan düğme kaybolduğu için odak karşılığı olan düğmeye geçer
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(open ? ".section-head button" : ".rail-open")?.focus({ preventScroll: true });
    });
  };

  const siteName = kurumQuery.data?.name ? siteTitle(kurumQuery.data.name) : "";
  const pageLabel = current.items.find((i) => i.to === location.pathname)?.label ?? current.label;
  useEffect(() => {
    if (siteName) document.title = `${pageLabel} | ${siteName}`;
  }, [pageLabel, siteName]);

  if (!session) return <Navigate to="/login" replace state={{ from: location }} />;

  // Yetkisi olmayan sayfanın adresi elle yazılırsa ya da yetki değiştiyse açılabilen ilk sayfaya gidilir
  if (!found) return <Navigate to={visible[0].items[0].to} replace />;

  const hasPages = current.items.length > 1;
  const themeLabel = theme === "dark" ? "Açık temaya geç" : "Koyu temaya geç";

  return (
    <div className={`app-shell ${hasPages && panelOpen ? "has-panel" : ""}`}>
      <header className="topbar">
        <strong>{siteName}</strong>
        <div className="flex">
          <button className="rail-tool" type="button" aria-label={themeLabel} onClick={toggle}>
            {theme === "dark" ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
          </button>
          <button className="rail-tool" type="button" aria-label="Çıkış yap" onClick={logout}>
            <LogOut size={18} aria-hidden />
          </button>
        </div>
      </header>

      <nav className="rail" aria-label="Bölümler">
        <div className="rail-sections">
          {hasPages && !panelOpen ? (
            <button
              className="rail-tool rail-open"
              type="button"
              title="Sayfa listesini göster"
              aria-label="Sayfa listesini göster"
              onClick={() => showPanel(true)}
            >
              <PanelLeftOpen size={20} aria-hidden />
            </button>
          ) : null}
          {visible.map((section) => {
            const active = section.key === current.key;
            return (
              <Link
                key={section.key}
                to={section.items.find((i) => i.to === lastVisited[section.key])?.to ?? section.items[0].to}
                className={`rail-link ${active ? "is-active" : ""}`}
                aria-current={active ? "true" : undefined}
                onClick={(e) => {
                  if (!active || section.items.length < 2) return;
                  // Açık bölüme yeniden basmak sayfa listesini açıp kapatır
                  e.preventDefault();
                  showPanel(!panelOpen);
                }}
              >
                <span className="rail-window">
                  <section.icon size={20} aria-hidden />
                </span>
                {section.label}
              </Link>
            );
          })}
        </div>
        <div className="rail-tools">
          <button className="rail-tool" type="button" title={themeLabel} aria-label={themeLabel} onClick={toggle}>
            {theme === "dark" ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
          </button>
          <button className="rail-tool" type="button" title="Çıkış yap" aria-label="Çıkış yap" onClick={logout}>
            <LogOut size={18} aria-hidden />
          </button>
        </div>
      </nav>

      {hasPages ? (
        <nav className="section-panel" aria-label={`${current.label} sayfaları`}>
          <div className="section-head">
            <p>{siteName}</p>
            <button
              className="btn btn-ghost btn-icon"
              type="button"
              title="Sayfa listesini gizle"
              aria-label="Sayfa listesini gizle"
              onClick={() => showPanel(false)}
            >
              <PanelLeftClose size={16} aria-hidden />
            </button>
          </div>
          <div className="section-links">
            {current.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/settings"}
                className={({ isActive }) => `section-link ${isActive ? "is-active" : ""}`}
              >
                <item.icon size={17} aria-hidden />
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>
      ) : null}

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
