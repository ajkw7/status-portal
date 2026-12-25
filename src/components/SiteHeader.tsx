import Link from "next/link";
import { Activity, Rss, FileJson, ShieldCheck } from "lucide-react";

export function SiteHeader({ isAuthenticated = false }: { isAuthenticated?: boolean }) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-slate-900 transition hover:opacity-80"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <span className="block text-sm font-semibold tracking-tight">
              Status Portal
            </span>
            <span className="block text-xs text-slate-500">
              System Health &amp; Incidents
            </span>
          </div>
        </Link>

        <nav
          aria-label="Primary"
          className="flex items-center gap-4 text-sm text-slate-600"
        >
          <a
            href="/api/v1/status.json"
            className="hidden items-center gap-1.5 transition hover:text-slate-900 sm:flex"
          >
            <FileJson className="h-4 w-4" aria-hidden="true" />
            <span>JSON</span>
          </a>
          <a
            href="/rss.xml"
            className="hidden items-center gap-1.5 transition hover:text-slate-900 sm:flex"
          >
            <Rss className="h-4 w-4" aria-hidden="true" />
            <span>RSS</span>
          </a>
          <Link
            href={isAuthenticated ? "/admin" : "/login"}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAuthenticated ? "Operator Console" : "Operator Login"}</span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
