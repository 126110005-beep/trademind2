import { Database, List, Mountain } from "lucide-react";

export const NAV_ITEMS = [
  { href: "/", label: "Terrain", icon: Mountain },
  { href: "/stocks", label: "Stocks", icon: List },
  { href: "/data", label: "Data", icon: Database },
] as const;

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
