"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type IconName = "home" | "compass" | "calendar" | "bookmark" | "user";

function NavIcon({ name }: { name: IconName }) {
  const common = { width: 21, height: 21, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.65, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const paths: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    compass: <><circle cx="12" cy="12" r="9" /><path d="m15.8 8.2-2.5 5.1-5.1 2.5 2.5-5.1 5.1-2.5Z" /></>,
    calendar: <><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 10h17M8 14h2m4 0h2m-8 3h2" /></>,
    bookmark: <><path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5Z" /></>,
    user: <><circle cx="12" cy="8" r="3.5" /><path d="M4.5 21a7.5 7.5 0 0 1 15 0" /></>
  };
  return <svg {...common}>{paths[name]}</svg>;
}

const navigation: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Главная", icon: "home" },
  { href: "/catalog", label: "Каталог", icon: "compass" },
  { href: "/schedule", label: "Расписание", icon: "calendar" },
  { href: "/library", label: "Моя библиотека", icon: "bookmark" },
  { href: "/profile", label: "Профиль", icon: "user" }
];

export function SiteShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      <header className="topbar">
        <Link className="brand" href="/" aria-label="OnikaAnime — главная"><span className="brand-mark">✦</span> Onika<span>Anime</span></Link>
        <nav className="desktop-nav" aria-label="Основная навигация">
          {navigation.map((item) => <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}><NavIcon name={item.icon} /><span>{item.label}</span></Link>)}
        </nav>
        <Link className="account-link" href="/profile"><NavIcon name="user" /><span>Профиль</span></Link>
      </header>
      <main className="page-content">{children}</main>
      <nav className="mobile-nav" aria-label="Нижняя навигация">
        {navigation.map((item) => <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}><NavIcon name={item.icon} /><small>{item.label}</small></Link>)}
      </nav>
    </>
  );
}
