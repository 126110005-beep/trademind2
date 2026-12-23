"use client";

import { AnimatePresence, domAnimation, LazyMotion, m, MotionConfig } from "framer-motion";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SECTORS } from "@/lib/market/universe";
import { SITE_NAME } from "@/lib/site";
import { IconButton } from "../ui/icon-button";
import { isActive, NAV_ITEMS } from "./nav-items";
import { StockSearch, type SearchStock } from "./search";
import { ThemeToggle } from "./theme-toggle";

export function Header({ stocks }: { stocks: SearchStock[] }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  const menuButton = useRef<HTMLButtonElement>(null);
  // Following any link closes the menu.
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    const wide = window.matchMedia("(min-width: 768px)");
    const onWide = () => wide.matches && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [menuOpen]);

  const close = () => setMenuOpen(false);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg">
      <div className="flex h-14 items-center gap-2 px-4 md:px-6">
        <Link href="/" className="mr-6 text-[1.0625rem] font-[680] tracking-tight">
          {SITE_NAME}
        </Link>
        <nav aria-label="Main" className="flex gap-1 max-md:hidden">
          {NAV_ITEMS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(pathname, href) ? "page" : undefined}
              className="grid h-9 place-items-center rounded-control px-3 text-sm text-ink-2 transition-colors hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:text-ink"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <StockSearch stocks={stocks} />
          <ThemeToggle />
          <IconButton
            ref={menuButton}
            label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen((open) => !open)}
            className="md:hidden"
          >
            {menuOpen ? <X aria-hidden /> : <Menu aria-hidden />}
          </IconButton>
        </div>
      </div>

      <LazyMotion features={domAnimation}>
        <MotionConfig reducedMotion="user">
          <AnimatePresence>
            {menuOpen && (
              <m.div
                id="mobile-menu"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="absolute inset-x-0 top-full max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b border-line bg-bg shadow-(--shadow) md:hidden"
              >
                <nav aria-label="Main" className="grid p-3">
                  {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
                    <Link
                      key={href}
                      href={href}
                      onClick={close}
                      aria-current={isActive(pathname, href) ? "page" : undefined}
                      className="flex min-h-12 items-center gap-3 rounded-control px-3 aria-[current=page]:bg-surface-2"
                    >
                      <Icon aria-hidden className="size-[18px] text-ink-3" />
                      {label}
                    </Link>
                  ))}
                </nav>
                <nav aria-label="Sectors" className="border-t border-line p-3">
                  <p className="px-3 pb-1 text-sm text-ink-3">Sectors</p>
                  <div className="grid grid-cols-2">
                    {SECTORS.filter(({ id }) => stocks.some((stock) => stock.sector === id)).map(({ id, name }) => (
                      <Link
                        key={id}
                        href={`/stocks?sector=${id}`}
                        onClick={close}
                        className="flex min-h-11 items-center rounded-control px-3 text-ink-2"
                      >
                        {name}
                      </Link>
                    ))}
                  </div>
                </nav>
              </m.div>
            )}
          </AnimatePresence>
        </MotionConfig>
      </LazyMotion>
    </header>
  );
}
