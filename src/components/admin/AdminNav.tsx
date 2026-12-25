"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, ExternalLink, LogOut } from "lucide-react";
import { canReadAuditLog, type UserRole } from "@/lib/domain";

const NAV_ITEMS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/incidents", label: "Incidents" },
  { href: "/admin/audit", label: "Audit Log" },
];

export function AdminNav({
  userEmail,
  userRole,
}: {
  userEmail: string;
  userRole: UserRole;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const items = NAV_ITEMS.filter(
    (item) => item.href !== "/admin/audit" || canReadAuditLog(userRole)
  );

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/admin"
            className="flex items-center gap-2 text-slate-900"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              Operator Console
            </span>
          </Link>

          <nav aria-label="Operator navigation" className="flex items-center gap-1">
            {items.map((item) => {
              const active =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <span>Public Status</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </Link>
          <span className="hidden sm:inline">
            {userEmail}{" "}
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600">
              {userRole}
            </span>
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3 w-3" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
