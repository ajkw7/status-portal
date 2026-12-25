import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { getCurrentUser } from "@/lib/auth";
import { getIncidentDetail } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function IncidentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [incident, user] = await Promise.all([
    getIncidentDetail(id),
    getCurrentUser(),
  ]);

  if (!incident) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <SiteHeader isAuthenticated={Boolean(user)} />

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to status overview
        </Link>

        <article className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {incident.title}
              </h1>
              <p className="mt-2 text-sm text-slate-600">
                {incident.impactSummary}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge value={incident.severity} />
              <StatusBadge value={incident.status} />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Opened {new Date(incident.createdAt).toUTCString()}</span>
            {incident.resolvedAt && (
              <>
                <span>•</span>
                <span>
                  Resolved {new Date(incident.resolvedAt).toUTCString()}
                </span>
              </>
            )}
          </div>

          {incident.components.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500">
                Affected components:
              </span>
              {incident.components.map((comp) => (
                <span
                  key={comp.id}
                  className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                >
                  {comp.name}
                </span>
              ))}
            </div>
          )}

          {incident.postmortemDetail?.published && (
            <div className="mt-5 rounded-lg border border-sky-200 bg-sky-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-sky-900">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>{incident.postmortemDetail.title}</span>
                </div>
                <Link
                  href={`/postmortems/${incident.postmortemDetail.slug}`}
                  className="text-sm font-medium text-sky-700 hover:underline"
                >
                  Read full postmortem →
                </Link>
              </div>
            </div>
          )}
        </article>

        <section
          aria-labelledby="timeline-heading"
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h2
            id="timeline-heading"
            className="text-sm font-semibold uppercase tracking-wide text-slate-600"
          >
            Update Timeline
          </h2>
          <ol className="mt-4 space-y-5 border-l-2 border-slate-200 pl-5">
            {incident.updates.map((upd) => (
              <li key={upd.id} className="relative">
                <span
                  className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-slate-400"
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={upd.status} />
                  <span className="text-xs text-slate-500">
                    {new Date(upd.createdAt).toUTCString()}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-800">{upd.message}</p>
                <p className="mt-1 text-xs text-slate-400">
                  Posted by {upd.authorName}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
