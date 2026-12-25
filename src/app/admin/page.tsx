import Link from "next/link";
import { ComponentsControlPanel } from "@/components/admin/ComponentsControlPanel";
import { StatusBadge } from "@/components/StatusBadge";
import {
  countActiveIncidents,
  listComponents,
  listIncidents,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  const [components, recentIncidents, activeCount] = await Promise.all([
    listComponents(),
    listIncidents({ page: 1, pageSize: 5 }),
    countActiveIncidents(),
  ]);

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Monitored Components
          </p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">
            {components.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Active Incidents
          </p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">
            {activeCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Total Recorded Incidents
          </p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">
            {recentIncidents.total}
          </p>
        </div>
      </div>

      <ComponentsControlPanel initialComponents={components} />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
            Recent Incidents
          </h2>
          <Link
            href="/admin/incidents"
            className="text-sm font-medium text-sky-700 hover:underline"
          >
            Manage all incidents →
          </Link>
        </div>
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          {recentIncidents.items.map((inc) => (
            <div
              key={inc.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
            >
              <div>
                <Link
                  href={`/incidents/${inc.id}`}
                  className="text-sm font-medium text-slate-900 hover:text-sky-700 hover:underline"
                >
                  {inc.title}
                </Link>
                <p className="text-xs text-slate-500">
                  {new Date(inc.updatedAt).toUTCString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge value={inc.severity} />
                <StatusBadge value={inc.status} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
