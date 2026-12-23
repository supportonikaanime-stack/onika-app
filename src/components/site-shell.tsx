"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const navigation = [
  { href: "/", label: "Главная", icon: "⌂" },
  { href: "/catalog", label: "Каталог", icon: "⌕" },
  { href: "/schedule", label: "Расписание", icon: "▦" },
  { href: "/shop", label: "Магазин", icon: "♧" },
  { href: "/profile", label: "Профиль", icon: "◉" }
];

export function SiteShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <>
      <header className="topbar">
        <Link className="brand" href="/" aria-label="OnikaAnime — главная">Onika<span>Anime</span></Link>
        <nav className="desktop-nav" aria-label="Основная навигация">
          {navigation.map((item) => (
            <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
        <Link className="account-link" href="/profile">Профиль</Link>
      </header>
      <main className="page-content">{children}</main>
      <nav className="mobile-nav" aria-label="Нижняя навигация">
        {navigation.map((item) => (
          <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}>
            <span aria-hidden="true">{item.icon}</span>
            <small>{item.label}</small>
          </Link>
        ))}
      </nav>
    </>
  );
}