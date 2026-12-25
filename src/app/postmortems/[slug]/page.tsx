import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { getCurrentUser } from "@/lib/auth";
import { getPostmortemBySlug } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function PostmortemPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await getCurrentUser();
  const postmortem = await getPostmortemBySlug(slug, Boolean(user));

  if (!postmortem) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <SiteHeader isAuthenticated={Boolean(user)} />

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to status overview
          </Link>
          {postmortem.incident && (
            <Link
              href={`/incidents/${postmortem.incident.id}`}
              className="text-sm font-medium text-sky-700 hover:underline"
            >
              View original incident →
            </Link>
          )}
        </div>

        <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <header className="border-b border-slate-100 pb-5">
            {!postmortem.published && (
              <span className="mb-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                Draft (visible only to operators)
              </span>
            )}
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {postmortem.title}
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              {postmortem.publishedAt
                ? `Published ${new Date(postmortem.publishedAt).toUTCString()}`
                : `Last updated ${new Date(postmortem.updatedAt).toUTCString()}`}
            </p>
          </header>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Executive Summary
            </h2>
            <p className="text-sm leading-relaxed text-slate-800">
              {postmortem.summary}
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Root Cause Analysis
            </h2>
            <p className="text-sm leading-relaxed text-slate-800">
              {postmortem.rootCause}
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Customer Impact
            </h2>
            <p className="text-sm leading-relaxed text-slate-800">
              {postmortem.impactDetails}
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Action Items
            </h2>
            {postmortem.actionItems.length === 0 ? (
              <p className="text-sm text-slate-500">
                No follow-up action items listed.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {postmortem.actionItems.map((item, idx) => (
                  <li
                    key={`${item.title}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{item.title}</p>
                      <p className="text-xs text-slate-500">
                        Owner: {item.owner}
                      </p>
                    </div>
                    <StatusBadge value={item.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </article>
      </main>
    </div>
  );
}
