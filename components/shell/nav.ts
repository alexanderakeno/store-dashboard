/**
 * Sidebar menu. Order and grouping follow the reference layout:
 * Dashboard · Promo · Target Fokus · Administrasi · Reporting · System.
 */
export type IconName =
  | "dashboard" | "trending" | "summary" | "users" | "wallet" | "package" | "stokan"
  | "gauge" | "sheet" | "sparkles" | "check" | "card" | "upload" | "chart" | "message" | "cloud" | "settings" | "tag" | "shield";

export interface NavLink {
  href: string;
  label: string;
  icon: IconName;
  color: string; // tailwind text color for the icon
  adminOnly?: boolean;
  ownerOnly?: boolean; // only the owner account (ADMIN_NIK) sees it
}

export interface NavGroup {
  label: string;
  icon: IconName;
  color: string;
  items: NavLink[];
}

export type NavEntry = NavGroup | NavLink;

export const NAV: NavEntry[] = [
  {
    label: "Dashboard",
    icon: "dashboard",
    color: "text-sky-400",
    items: [
      { href: "/home", label: "Overview", icon: "dashboard", color: "text-sky-400" },
      { href: "/target", label: "Target", icon: "gauge", color: "text-blue-400" },
      { href: "/sales", label: "Daily Sales", icon: "trending", color: "text-emerald-400" },
      { href: "/summary", label: "Daily Summary", icon: "summary", color: "text-amber-400" },
      { href: "/week-performance", label: "Weekly Performance", icon: "chart", color: "text-lime-400" },
      { href: "/staff", label: "Staff Performance", icon: "users", color: "text-violet-400" },
      { href: "/kpi-staff", label: "KPI Staff", icon: "users", color: "text-fuchsia-400" },
      { href: "/qoala", label: "Qoala", icon: "shield", color: "text-emerald-400" },
      { href: "/incentive", label: "Est. Incentive", icon: "wallet", color: "text-cyan-400" },
      { href: "/soh", label: "SOH", icon: "package", color: "text-orange-400" },
      { href: "/so-acc", label: "SO Aksesoris", icon: "check", color: "text-amber-400" },
      { href: "/stokan", label: "Stokan", icon: "stokan", color: "text-slate-300" },
      { href: "/pricelist", label: "Price List", icon: "tag", color: "text-pink-400" },
      { href: "/price-ticket", label: "Price Ticket", icon: "tag", color: "text-rose-400" },
      { href: "/markas", label: "Markas AI 3D", icon: "sparkles", color: "text-orange-400", ownerOnly: true },
    ],
  },
  {
    label: "Promo",
    icon: "tag",
    color: "text-amber-300",
    items: [
      { href: "/promo-bank", label: "Promo Bank", icon: "card", color: "text-blue-400" },
      { href: "/promo-apple", label: "Promo Apple", icon: "tag", color: "text-slate-200" },
      { href: "/promo-android", label: "Promo Android", icon: "tag", color: "text-emerald-400" },
      { href: "/promo-po", label: "Promo PO", icon: "tag", color: "text-violet-400" },
      { href: "/promo-pwp", label: "Promo PWP", icon: "tag", color: "text-sky-400" },
      { href: "/promo-booster", label: "Promo Booster", icon: "sparkles", color: "text-amber-300" },
    ],
  },
  {
    label: "Target Fokus",
    icon: "gauge",
    color: "text-violet-400",
    items: [
      { href: "/focus/lob", label: "LOB Target Fokus", icon: "gauge", color: "text-rose-400" },
      { href: "/focus/3pp", label: "Product Fokus 3PP", icon: "sheet", color: "text-yellow-400" },
      { href: "/focus/vas", label: "VAS Fokus", icon: "sparkles", color: "text-fuchsia-400" },
    ],
  },
  {
    label: "Administrasi",
    icon: "check",
    color: "text-orange-400",
    items: [
      { href: "/mading", label: "Mading", icon: "sheet", color: "text-sky-400" },
      { href: "/bnpl", label: "BNPL & Trade-In", icon: "card", color: "text-emerald-400" },
      { href: "/petty-cash", label: "Petty Cash", icon: "wallet", color: "text-amber-400", adminOnly: true },
      { href: "/checklist/spv", label: "Checklist Store - SPV", icon: "check", color: "text-teal-400" },
      { href: "/checklist/staff", label: "Checklist Store - Staff", icon: "check", color: "text-cyan-400" },
      { href: "/upload", label: "Data Upload", icon: "upload", color: "text-indigo-400" },
    ],
  },
  { href: "/dra", label: "DRA Stok & Sales", icon: "package", color: "text-teal-300", adminOnly: true },
  {
    label: "Reporting",
    icon: "chart",
    color: "text-emerald-400",
    items: [
      { href: "/feedback", label: "Feedback", icon: "message", color: "text-rose-400" },
      { href: "/cx", label: "NPS/CX & GR", icon: "cloud", color: "text-sky-400" },
      { href: "/weekly", label: "Weekly Report", icon: "chart", color: "text-emerald-400" },
      { href: "/weekly-reason", label: "Weekly Reason", icon: "sparkles", color: "text-amber-400" },
    ],
  },
  {
    label: "System",
    icon: "settings",
    color: "text-slate-400",
    items: [
      { href: "/cutoff", label: "Cut Off & Rekonsiliasi", icon: "shield", color: "text-emerald-300" },
      { href: "/access-log", label: "Log Akses", icon: "users", color: "text-sky-300", adminOnly: true },
      { href: "/settings", label: "Settings", icon: "settings", color: "text-slate-400" },
    ],
  },
];

export const isGroup = (e: NavEntry): e is NavGroup => "items" in e;

/** Page title for a pathname (used by the header breadcrumb). */
export function titleFor(path: string): string {
  for (const e of NAV) {
    const links = isGroup(e) ? e.items : [e];
    const hit = links.find((l) => path === l.href || path.startsWith(`${l.href}/`));
    if (hit) return hit.label;
  }
  return "Overview";
}
