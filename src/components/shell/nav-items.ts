import { Bell, Bookmark, Circle, Database, FlaskConical, LayoutDashboard, List, Mountain, ScanLine, Wallet, type LucideIcon } from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Left out when this copy of the site has no accounts. */
  account?: true;
}

const ITEMS: NavItem[] = [
  { href: "/", label: "Terrain", icon: Mountain },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/sectors", label: "Sectors", icon: Circle },
  { href: "/stocks", label: "Stocks", icon: List },
  { href: "/strategies", label: "Strategies", icon: FlaskConical },
  { href: "/paper", label: "Paper", icon: Wallet, account: true },
  { href: "/scanner", label: "Scanner", icon: ScanLine },
  { href: "/alerts", label: "Alerts", icon: Bell, account: true },
  { href: "/watchlists", label: "Watchlists", icon: Bookmark, account: true },
  { href: "/data", label: "Data", icon: Database },
];

export const navItems = (accounts: boolean) => ITEMS.filter((item) => accounts || !item.account);

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
