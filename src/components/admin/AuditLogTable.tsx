"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";

interface AuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: number;
}

interface AuditResponse {
  items: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

async function fetchAuditLogs(page: number): Promise<AuditResponse> {
  const response = await fetch(`/api/audit?page=${page}&pageSize=15`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error("Failed to load audit log");
  }
  return (await response.json()) as AuditResponse;
}

export function AuditLogTable() {
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ["audit", page],
    queryFn: () => fetchAuditLogs(page),
    placeholderData: keepPreviousData,
  });

  const data = query.data;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Operator Audit Log
        </h1>
        <p className="text-sm text-slate-500">
          Append-only record of component status changes, incident updates, and
          postmortem publications.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Target</th>
              <th className="px-4 py-3">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {query.isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-slate-500">
                  Loading audit logs...
                </td>
              </tr>
            ) : query.isError ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-rose-700">
                  Failed to load audit logs.
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-slate-500">
                  No audit events recorded yet.
                </td>
              </tr>
            ) : (
              data.items.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                    {new Date(entry.createdAt).toUTCString()}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-700">
                    {entry.actorEmail}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-medium text-slate-900">
                    {entry.action}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                    {entry.targetType}:{entry.targetId}
                  </td>
                  <td className="max-w-xs truncate px-4 py-3 font-mono text-xs text-slate-500">
                    {entry.details}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>
            Page {data.page} of {data.totalPages} ({data.total} entries)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
