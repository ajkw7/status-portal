import Link from "next/link";
import { AlertTriangle, CheckCircle2, FileText, Wrench } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { UptimeBars } from "@/components/UptimeBars";
import { getCurrentUser } from "@/lib/auth";
import {
  formatOverallHeadline,
  formatStatusLabel,
  type ComponentStatus,
} from "@/lib/domain";
import {
  getPublicStatusSnapshot,
  type ComponentWithUptimeDTO,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

function bannerClasses(status: ComponentStatus): string {
  switch (status) {
    case "operational":
      return "border-emerald-300 bg-emerald-600 text-white";
    case "degraded_performance":
      return "border-amber-300 bg-amber-500 text-white";
    case "partial_outage":
      return "border-orange-300 bg-orange-600 text-white";
    case "major_outage":
      return "border-rose-300 bg-rose-600 text-white";
    case "maintenance":
      return "border-sky-300 bg-sky-600 text-white";
  }
}

function BannerIcon({ status }: { status: ComponentStatus }) {
  if (status === "operational") {
    return <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />;
  }
  if (status === "maintenance") {
    return <Wrench className="h-6 w-6 shrink-0" aria-hidden="true" />;
  }
  return <AlertTriangle className="h-6 w-6 shrink-0" aria-hidden="true" />;
}

function groupComponents(list: ComponentWithUptimeDTO[]) {
  const map = new Map<string, ComponentWithUptimeDTO[]>();
  for (const item of list) {
    const arr = map.get(item.groupName) ?? [];
    arr.push(item);
    map.set(item.groupName, arr);
  }
  return [...map.entries()];
}

export default async function PublicStatusPage() {
  const [snapshot, user] = await Promise.all([
    getPublicStatusSnapshot(),
    getCurrentUser(),
  ]);
  const groups = groupComponents(snapshot.components);

  return (
    <div className="min-h-screen bg-slate-50">
      <SiteHeader isAuthenticated={Boolean(user)} />

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        <section
          aria-label="Overall system status"
          className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border px-6 py-5 shadow-xs ${bannerClasses(snapshot.overallStatus)}`}
        >
          <div className="flex items-center gap-3">
            <BannerIcon status={snapshot.overallStatus} />
            <div>
              <h1 className="text-xl font-semibold tracking-tight">
                {formatOverallHeadline(snapshot.overallStatus)}
              </h1>
              <p className="text-sm opacity-90">
                Status snapshot generated{" "}
                <span className="font-mono">
                  {new Date(snapshot.generatedAt).toUTCString()}
                </span>
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-medium backdrop-blur-xs">
            {snapshot.activeIncidents.length} active incident
            {snapshot.activeIncidents.length === 1 ? "" : "s"}
          </span>
        </section>

        {snapshot.activeIncidents.length > 0 && (
          <section aria-labelledby="active-incidents-heading" className="space-y-3">
            <h2
              id="active-incidents-heading"
              className="text-sm font-semibold uppercase tracking-wide text-slate-600"
            >
              Active Incidents
            </h2>
            <div className="space-y-3">
              {snapshot.activeIncidents.map((inc) => (
                <article
                  key={inc.id}
                  className="rounded-xl border border-amber-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/incidents/${inc.id}`}
                        className="text-base font-semibold text-slate-900 hover:text-sky-700 hover:underline"
                      >
                        {inc.title}
                      </Link>
                      <p className="mt-1 text-sm text-slate-600">
                        {inc.impactSummary}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge value={inc.severity} />
                      <StatusBadge value={inc.status} />
                    </div>
                  </div>
                  {inc.latestUpdate && (
                    <div className="mt-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                      <span className="font-medium text-slate-900">
                        {formatStatusLabel(inc.latestUpdate.status)}:
                      </span>{" "}
                      {inc.latestUpdate.message}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        <section aria-labelledby="components-heading" className="space-y-5">
          <h2
            id="components-heading"
            className="text-sm font-semibold uppercase tracking-wide text-slate-600"
          >
            System Components
          </h2>
          {groups.map(([groupName, items]) => (
            <div
              key={groupName}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
            >
              <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3">
                <h3 className="text-sm font-semibold text-slate-800">
                  {groupName}
                </h3>
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((comp) => (
                  <div key={comp.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">{comp.name}</p>
                        <p className="text-xs text-slate-500">
                          {comp.description}
                        </p>
                      </div>
                      <StatusBadge value={comp.status} />
                    </div>
                    <UptimeBars
                      days={comp.uptimeDays}
                      uptime90dPct={comp.uptime90dPct}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>

        <section
          aria-labelledby="recent-history-heading"
          className="grid gap-6 md:grid-cols-2"
        >
          <div className="space-y-3">
            <h2
              id="recent-history-heading"
              className="text-sm font-semibold uppercase tracking-wide text-slate-600"
            >
              Recent Resolved Incidents
            </h2>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              {snapshot.recentResolved.length === 0 ? (
                <p className="p-5 text-sm text-slate-500">
                  No resolved incidents recorded yet.
                </p>
              ) : (
                snapshot.recentResolved.map((inc) => (
                  <div key={inc.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/incidents/${inc.id}`}
                        className="text-sm font-medium text-slate-900 hover:text-sky-700 hover:underline"
                      >
                        {inc.title}
                      </Link>
                      <StatusBadge value={inc.severity} />
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                      {inc.impactSummary}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        {new Date(inc.resolvedAt ?? inc.updatedAt).toUTCString()}
                      </span>
                      {inc.postmortem?.published && (
                        <Link
                          href={`/postmortems/${inc.postmortem.slug}`}
                          className="font-medium text-sky-700 hover:underline"
                        >
                          Read postmortem →
                        </Link>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Published Postmortems
            </h2>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              {snapshot.publishedPostmortems.length === 0 ? (
                <p className="p-5 text-sm text-slate-500">
                  No postmortems published yet.
                </p>
              ) : (
                snapshot.publishedPostmortems.map((pm) => (
                  <div key={pm.id} className="p-4">
                    <Link
                      href={`/postmortems/${pm.slug}`}
                      className="flex items-center gap-2 text-sm font-medium text-slate-900 hover:text-sky-700 hover:underline"
                    >
                      <FileText
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span>{pm.title}</span>
                    </Link>
                    <p className="mt-1 text-xs text-slate-600">{pm.summary}</p>
                    {pm.publishedAt && (
                      <p className="mt-2 text-xs text-slate-500">
                        Published {new Date(pm.publishedAt).toUTCString()}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
