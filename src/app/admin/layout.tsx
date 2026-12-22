"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Armchair, BarChart3, Calendar, ClipboardList, LayoutDashboard, LogOut, MonitorPlay, Phone, ShieldCheck, Users } from "lucide-react";
import { MediaVolumeHint } from "@/components/VolumeMedia";
import { useAdminSession } from "@/hooks/useAdminSession";

const ownerNavItems = [
  { href: "/admin", label: "Prehľad", icon: LayoutDashboard, exact: true },
  {
    href: "/admin/udalosti",
    label: "Udalosti",
    icon: Calendar,
    exact: false,
    isActive: (pathname: string) =>
      pathname.startsWith("/admin/udalosti") && !pathname.includes("/prezentacia-kvizu"),
  },
  {
    href: "/admin/hotove-kvizy",
    label: "Kvízy",
    icon: MonitorPlay,
    exact: false,
    isActive: (pathname: string) => pathname.startsWith("/admin/hotove-kvizy"),
  },
  { href: "/admin/statistiky", label: "Štatistiky", icon: BarChart3, exact: false },
  { href: "/admin/registracie", label: "Registrácie", icon: ClipboardList, exact: false },
  { href: "/admin/kontakty", label: "Kontakty", icon: Phone, exact: false },
  { href: "/admin/timy", label: "Tímy", icon: Users, exact: false },
  {
    href: "/admin/zasadacie",
    label: "Zasadacie",
    icon: Armchair,
    exact: false,
    isActive: (pathname: string) => pathname.startsWith("/admin/zasadacie"),
  },
  { href: "/admin/moderatori", label: "Moderátori", icon: ShieldCheck, exact: false },
];

const moderatorNavItems = [
  { href: "/admin", label: "Prehľad", icon: LayoutDashboard, exact: true },
  {
    href: "/admin/udalosti",
    label: "Udalosti",
    icon: Calendar,
    exact: false,
    isActive: (pathname: string) =>
      pathname.startsWith("/admin/udalosti") && !pathname.includes("/prezentacia-kvizu"),
  },
  {
    href: "/admin/hotove-kvizy",
    label: "Kvízy",
    icon: MonitorPlay,
    exact: false,
    isActive: (pathname: string) => pathname.startsWith("/admin/hotove-kvizy"),
  },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, loading: sessionLoading, isModerator } = useAdminSession();
  const isFullscreen =
    pathname.includes("/prezentacia") || /\/hotove-kvizy\/[^/]+\/prehrat$/.test(pathname);

  if (isFullscreen) {
    return (
      <>
        {children}
        <MediaVolumeHint />
      </>
    );
  }

  const handleLogout = async () => {
    await fetch("/api/admin/login", { method: "DELETE" });
    router.push("/admin/login");
  };

  const navItems = sessionLoading ? [] : isModerator ? moderatorNavItems : ownerNavItems;

  const linkClass = (active: boolean) =>
    `flex items-center gap-2 lg:gap-3 px-3 py-2 lg:py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
      active
        ? "bg-brand-orange text-brand-btn-fg shadow-sm"
        : "text-brand-muted hover:bg-brand-hover hover:text-brand-text"
    }`;

  return (
    <div className="admin-shell min-h-screen bg-brand-bg overflow-x-clip">
      <aside className="hidden lg:flex w-56 bg-brand-card border-r border-brand-border flex-col fixed top-16 bottom-0 left-0 z-40">
        <div className="p-5 border-b border-brand-border">
          <Link href="/" className="font-display text-xl text-brand-text tracking-wider">
            MUDRC{" "}
            <span className="bg-gradient-to-r from-brand-orange to-orange-400 bg-clip-text text-transparent">
              ADMIN
            </span>
          </Link>
          {session?.username && (
            <p className="text-xs text-brand-muted mt-2">
              {isModerator ? `Moderátor · ${session.username}` : "Majiteľ"}
            </p>
          )}
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const active = item.isActive
              ? item.isActive(pathname)
              : item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);
            return (
              <a key={item.href} href={item.href} className={linkClass(active)}>
                <item.icon className="w-4 h-4" />
                {item.label}
              </a>
            );
          })}
        </nav>
        <div className="p-3 border-t border-brand-border">
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold text-brand-muted hover:bg-brand-hover hover:text-brand-text w-full transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Odhlásiť sa
          </button>
        </div>
      </aside>

      <nav className="lg:hidden fixed top-[65px] inset-x-0 z-50 bg-brand-card border-b border-brand-border px-3 py-2 overflow-x-auto overflow-y-hidden overscroll-x-contain">
        <div className="flex items-center gap-1 min-w-max">
          {navItems.map((item) => {
            const active = item.isActive
              ? item.isActive(pathname)
              : item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);
            return (
              <a key={item.href} href={item.href} className={linkClass(active)}>
                <item.icon className="w-4 h-4" />
                {item.label}
              </a>
            );
          })}
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold text-brand-muted hover:bg-brand-hover hover:text-brand-text shrink-0"
          >
            <LogOut className="w-4 h-4" />
            Odhlás
          </button>
        </div>
      </nav>

      <main className={`box-border min-w-0 max-w-full overflow-x-clip mt-[65px] pt-14 lg:pt-8 px-4 sm:px-8 lg:px-10 lg:ml-56 lg:w-[calc(100%-14rem)] ${
        pathname.startsWith("/admin/zasadacie/") && pathname !== "/admin/zasadacie"
          ? "py-4 lg:py-5 pb-10"
          : "py-6 lg:py-10 pb-12"
      }`}>
        {children}
      </main>
      <MediaVolumeHint />
    </div>
  );
}
