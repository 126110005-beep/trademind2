"use client";

import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { cx } from "@/lib/cx";
import type { SectorId } from "@/lib/market/types";
import { SECTORS } from "@/lib/market/universe";
import { isActive, navItems } from "./nav-items";
import { setSidebarCollapsed, useSidebarCollapsed } from "./preferences";

const row =
  "flex h-10 items-center gap-3 rounded-control px-3 text-sm text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:text-ink [&_svg]:size-[18px] [&_svg]:shrink-0";

/** Desktop navigation for app pages. Phones use the menu in the header. */
export function Sidebar({ sectors, accounts }: { sectors: SectorId[]; accounts: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const collapsed = useSidebarCollapsed();
  const [sectorsOpen, setSectorsOpen] = useState(true);
  const activeSector = pathname === "/stocks" ? params.get("sector") : null;

  return (
    <aside className="sticky top-14 flex h-[calc(100dvh-3.5rem)] w-(--sidebar) shrink-0 flex-col border-r border-line p-3 transition-[width] duration-200 ease-out max-md:hidden">
      <nav aria-label="Workspace" className="flex min-h-0 flex-col gap-1 overflow-y-auto">
        {navItems(accounts).map(({ href, label, icon: Icon }) => (
          <div key={href} className="flex flex-col gap-1">
            <div className="relative">
              <Link
                href={href}
                title={collapsed ? label : undefined}
                aria-label={label}
                aria-current={isActive(pathname, href) && !activeSector ? "page" : undefined}
                className={row}
              >
                <Icon aria-hidden />
                {!collapsed && label}
              </Link>
              {href === "/stocks" && !collapsed && (
                <button
                  type="button"
                  aria-label={sectorsOpen ? "Hide sectors" : "Show sectors"}
                  aria-expanded={sectorsOpen}
                  aria-controls="sidebar-sectors"
                  onClick={() => setSectorsOpen((open) => !open)}
                  className="absolute top-1 right-1 grid size-8 place-items-center rounded-control text-ink-3 hover:text-ink"
                >
                  <ChevronDown aria-hidden className={cx("size-4 transition-transform", !sectorsOpen && "-rotate-90")} />
                </button>
              )}
            </div>
            {href === "/stocks" && !collapsed && sectorsOpen && (
              <ul id="sidebar-sectors" className="mb-1 ml-[1.3rem] border-l border-line pl-3">
                {SECTORS.filter(({ id }) => sectors.includes(id)).map(({ id, name }) => (
                  <li key={id}>
                    <Link
                      href={`/stocks?sector=${id}`}
                      aria-current={activeSector === id ? "page" : undefined}
                      className={cx(row, "h-8")}
                    >
                      {name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </nav>
      <button
        type="button"
        onClick={() => setSidebarCollapsed(!collapsed)}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={collapsed ? "Expand sidebar" : undefined}
        className={cx(row, "mt-auto")}
      >
        {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
        {!collapsed && "Collapse"}
      </button>
    </aside>
  );
}
