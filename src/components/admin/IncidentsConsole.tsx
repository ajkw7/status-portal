"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import {
  COMPONENT_STATUSES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  formatStatusLabel,
  type ActionItem,
  type ComponentStatus,
  type IncidentSeverity,
  type IncidentStatus,
} from "@/lib/domain";
import type { RestoreResult } from "@/lib/component-status";
import type {
  ComponentDTO,
  IncidentDetailDTO,
  IncidentListItemDTO,
} from "@/lib/queries";

const SEARCH_DEBOUNCE_MS = 300;
/** The highest page the API accepts. */
const MAX_PAGE = 1000;

interface IncidentsPageData {
  items: IncidentListItemDTO[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

async function fetchIncidents(params: {
  status: string;
  severity: string;
  q: string;
  page: number;
}): Promise<IncidentsPageData> {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.severity) qs.set("severity", params.severity);
  if (params.q) qs.set("q", params.q);
  qs.set("page", String(params.page));
  qs.set("pageSize", "10");

  const response = await fetch(`/api/incidents?${qs.toString()}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error("Failed to load incidents");
  }
  return (await response.json()) as IncidentsPageData;
}

function CreateIncidentForm({
  components,
  onCreated,
}: {
  components: ComponentDTO[];
  onCreated: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("major");
  const [status, setStatus] = useState<IncidentStatus>("investigating");
  const [impactSummary, setImpactSummary] = useState("");
  const [message, setMessage] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [applyStatus, setApplyStatus] = useState<ComponentStatus | "">("");
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          severity,
          status,
          impactSummary,
          message,
          componentIds: selectedIds,
          applyComponentStatus: applyStatus || undefined,
        }),
      });
      const data = (await response.json()) as {
        incident?: { id: string; title: string };
        error?: string;
      };
      if (!response.ok || !data.incident) {
        throw new Error(data.error ?? "Failed to create incident");
      }
      return data.incident;
    },
    onSuccess: (created) => {
      setTitle("");
      setImpactSummary("");
      setMessage("");
      setSelectedIds([]);
      setApplyStatus("");
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["incidents"] });
      void queryClient.invalidateQueries({ queryKey: ["components"] });
      void queryClient.invalidateQueries({ queryKey: ["audit"] });
      onCreated(`Created incident "${created.title}".`);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Failed to create incident");
    },
  });

  function toggleComp(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    createMutation.mutate();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <h2 className="text-base font-semibold text-slate-900">
        Open New Incident
      </h2>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label
            htmlFor="inc-title"
            className="block text-xs font-medium text-slate-700"
          >
            Title
          </label>
          <input
            id="inc-title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Search Index Outage"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="inc-severity"
              className="block text-xs font-medium text-slate-700"
            >
              Severity
            </label>
            <select
              id="inc-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              {INCIDENT_SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  {formatStatusLabel(sev)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="inc-status"
              className="block text-xs font-medium text-slate-700"
            >
              Status
            </label>
            <select
              id="inc-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as IncidentStatus)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              {INCIDENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {formatStatusLabel(st)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="inc-impact"
            className="block text-xs font-medium text-slate-700"
          >
            Impact summary
          </label>
          <input
            id="inc-impact"
            required
            value={impactSummary}
            onChange={(e) => setImpactSummary(e.target.value)}
            placeholder="Brief customer-facing description of impact"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
          />
        </div>
        <div>
          <label
            htmlFor="inc-message"
            className="block text-xs font-medium text-slate-700"
          >
            Initial update message
          </label>
          <input
            id="inc-message"
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="We are investigating elevated errors..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600">
            Affected components:
          </span>
          {components.map((comp) => {
            const active = selectedIds.includes(comp.id);
            return (
              <button
                key={comp.id}
                type="button"
                onClick={() => toggleComp(comp.id)}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {comp.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Set affected component status"
            value={applyStatus}
            onChange={(e) =>
              setApplyStatus(e.target.value as ComponentStatus | "")
            }
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="">Keep component statuses</option>
            {COMPONENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                Set to {formatStatusLabel(st)}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {createMutation.isPending ? "Creating..." : "Create Incident"}
          </button>
        </div>
      </div>
    </form>
  );
}

function describeRestore(result: RestoreResult | null | undefined): string {
  if (!result) {
    return "";
  }
  const names = (list: { name: string }[]) => list.map((c) => c.name).join(", ");
  const parts: string[] = [];
  if (result.restored.length > 0) {
    parts.push(`Restored to Operational: ${names(result.restored)}.`);
  }
  if (result.stillAffected.length > 0) {
    parts.push(
      `Not restored, because another open incident affects them: ${names(result.stillAffected)}.`
    );
  }
  if (parts.length === 0) {
    parts.push("No component needed to be restored.");
  }
  return ` ${parts.join(" ")}`;
}

function PostUpdatePanel({
  incident,
  onDone,
}: {
  incident: IncidentListItemDTO;
  onDone: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<IncidentStatus>(incident.status);
  // What the operator is looking at while writing. Not taken from the list,
  // which may refresh in the meantime.
  const [seenStatus, setSeenStatus] = useState<IncidentStatus>(incident.status);
  const [message, setMessage] = useState("");
  const [restore, setRestore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/incidents/${incident.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          message,
          restoreComponentsOnResolve: restore,
          expectedStatus: seenStatus,
        }),
      });
      const data = (await response.json()) as {
        components?: RestoreResult | null;
        currentStatus?: IncidentStatus;
        error?: string;
      };
      if (!response.ok) {
        if (data.currentStatus) {
          setSeenStatus(data.currentStatus);
          setStatus(data.currentStatus);
          void queryClient.invalidateQueries({ queryKey: ["incidents"] });
        }
        throw new Error(data.error ?? "Failed to update incident");
      }
      return data.components;
    },
    onSuccess: (restoreResult) => {
      setMessage("");
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["incidents"] });
      void queryClient.invalidateQueries({ queryKey: ["components"] });
      void queryClient.invalidateQueries({ queryKey: ["audit"] });
      onDone(
        `Updated "${incident.title}" to ${formatStatusLabel(status)}.${describeRestore(restoreResult)}`
      );
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Failed to update incident");
    },
  });

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
      {error && (
        <p role="alert" className="text-xs text-rose-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={`New status for ${incident.title}`}
          value={status}
          onChange={(e) => setStatus(e.target.value as IncidentStatus)}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        >
          {INCIDENT_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatStatusLabel(st)}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Write update message..."
          aria-label={`Update message for ${incident.title}`}
          className="min-w-[220px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
        />
        {status === "resolved" && seenStatus !== "resolved" && (
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={restore}
              onChange={(e) => setRestore(e.target.checked)}
            />
            Restore components that no other open incident affects
          </label>
        )}
        <button
          type="button"
          disabled={mutation.isPending || message.trim().length < 3}
          onClick={() => mutation.mutate()}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          Post Update
        </button>
      </div>
    </div>
  );
}

const NEW_ACTION_ITEM: ActionItem = { title: "", owner: "", status: "open" };
const ACTION_ITEM_STATUSES: ActionItem["status"][] = [
  "open",
  "in_progress",
  "done",
];

type SavedPostmortem = NonNullable<IncidentDetailDTO["postmortemDetail"]>;

async function fetchPostmortem(
  incidentId: string
): Promise<SavedPostmortem | null> {
  const response = await fetch(`/api/incidents/${incidentId}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error("Failed to load the postmortem");
  }
  const data = (await response.json()) as { incident: IncidentDetailDTO };
  return data.incident.postmortemDetail;
}

/** Shows the editor only once the saved content is known. */
function PostmortemPanel({
  incident,
  canPublish,
  onDone,
}: {
  incident: IncidentListItemDTO;
  canPublish: boolean;
  onDone: (msg: string) => void;
}) {
  const [saved, setSaved] = useState<SavedPostmortem | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const incidentId = incident.id;

  useEffect(() => {
    let cancelled = false;
    fetchPostmortem(incidentId).then(
      (postmortem) => {
        if (!cancelled) setSaved(postmortem);
      },
      () => {
        if (!cancelled) setFailed(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [incidentId, attempt]);

  function reload() {
    setSaved(undefined);
    setFailed(false);
    setAttempt((n) => n + 1);
  }

  if (failed) {
    return (
      <div
        role="alert"
        className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
      >
        <span>The saved postmortem could not be loaded.</span>
        <button
          type="button"
          onClick={reload}
          className="font-medium underline"
        >
          Try again
        </button>
      </div>
    );
  }
  if (saved === undefined) {
    return (
      <p className="mt-3 rounded-lg border border-sky-200 bg-sky-50/70 p-4 text-xs text-slate-600">
        Loading postmortem...
      </p>
    );
  }
  return (
    <PostmortemEditor
      incident={incident}
      saved={saved}
      canPublish={canPublish}
      onReload={reload}
      onDone={onDone}
    />
  );
}

function PostmortemEditor({
  incident,
  saved,
  canPublish,
  onReload,
  onDone,
}: {
  incident: IncidentListItemDTO;
  saved: SavedPostmortem | null;
  canPublish: boolean;
  onReload: () => void;
  onDone: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(
    saved?.title ?? `Postmortem: ${incident.title}`
  );
  const [summary, setSummary] = useState(saved?.summary ?? "");
  const [rootCause, setRootCause] = useState(saved?.rootCause ?? "");
  const [impactDetails, setImpactDetails] = useState(
    saved?.impactDetails ?? incident.impactSummary
  );
  const [actionItems, setActionItems] = useState<ActionItem[]>(
    saved?.actionItems ?? []
  );
  const [published, setPublished] = useState(saved?.published ?? false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const mutation = useMutation({
    mutationFn: async () => {
      if (actionItems.some((item) => !item.title.trim() || !item.owner.trim())) {
        throw new Error("Every action item needs a title and an owner");
      }
      const response = await fetch(`/api/incidents/${incident.id}/postmortem`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          summary,
          rootCause,
          impactDetails,
          published,
          actionItems,
          expectedUpdatedAt: saved?.updatedAt ?? null,
        }),
      });
      const data = (await response.json()) as {
        postmortem?: { slug: string };
        conflict?: boolean;
        error?: string;
      };
      if (!response.ok || !data.postmortem) {
        setConflict(Boolean(data.conflict));
        throw new Error(data.error ?? "Failed to save postmortem");
      }
      return data.postmortem;
    },
    onSuccess: (pm) => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["incidents"] });
      void queryClient.invalidateQueries({ queryKey: ["audit"] });
      onDone(
        published
          ? `Published postmortem at /postmortems/${pm.slug}.`
          : `Saved draft postmortem.`
      );
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Failed to save postmortem");
    },
  });

  function updateActionItem(index: number, patch: Partial<ActionItem>) {
    setActionItems((items) =>
      items.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  }

  return (
    <div className="mt-3 space-y-2.5 rounded-lg border border-sky-200 bg-sky-50/70 p-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-sky-900">
        Postmortem Editor
      </h3>
      {error && (
        <p role="alert" className="text-xs text-rose-700">
          {error}
          {conflict && (
            <>
              {" "}
              <button
                type="button"
                onClick={onReload}
                className="font-medium underline"
              >
                Discard my text and load the current version
              </button>
            </>
          )}
        </p>
      )}
      <input
        aria-label="Postmortem title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Postmortem title"
        className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
      />
      <textarea
        aria-label="Postmortem summary"
        rows={2}
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        placeholder="Executive summary (at least 5 characters)"
        className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
      />
      <textarea
        aria-label="Postmortem root cause"
        rows={2}
        value={rootCause}
        onChange={(e) => setRootCause(e.target.value)}
        placeholder="Root cause analysis (at least 5 characters)"
        className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
      />
      <input
        aria-label="Postmortem impact details"
        value={impactDetails}
        onChange={(e) => setImpactDetails(e.target.value)}
        placeholder="Customer impact details"
        className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
      />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-medium text-slate-700">
          Action items
        </legend>
        {actionItems.map((item, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <input
              aria-label={`Action item ${index + 1} title`}
              value={item.title}
              onChange={(e) => updateActionItem(index, { title: e.target.value })}
              placeholder="What has to be done"
              className="min-w-[200px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <input
              aria-label={`Action item ${index + 1} owner`}
              value={item.owner}
              onChange={(e) => updateActionItem(index, { owner: e.target.value })}
              placeholder="Owner"
              className="w-36 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <select
              aria-label={`Action item ${index + 1} status`}
              value={item.status}
              onChange={(e) =>
                updateActionItem(index, {
                  status: e.target.value as ActionItem["status"],
                })
              }
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {ACTION_ITEM_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {formatStatusLabel(st)}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label={`Remove action item ${index + 1}`}
              onClick={() =>
                setActionItems((items) => items.filter((_, i) => i !== index))
              }
              className="text-xs font-medium text-slate-600 hover:underline"
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setActionItems((items) => [...items, NEW_ACTION_ITEM])}
          className="text-xs font-medium text-sky-700 hover:underline"
        >
          Add action item
        </button>
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {canPublish ? (
          <label className="flex items-center gap-1.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
            />
            Publish publicly
          </label>
        ) : (
          <span className="text-xs text-slate-600">
            An admin can publish the draft.
          </span>
        )}
        <button
          type="button"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
          className="rounded-md bg-sky-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-50"
        >
          {mutation.isPending
            ? "Saving..."
            : published
              ? "Publish Postmortem"
              : "Save Draft"}
        </button>
      </div>
    </div>
  );
}

/** Next.js passes this on to useSearchParams without asking the server. */
function updateParams(patch: Record<string, string>) {
  const next = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(patch)) {
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
  }
  const qs = next.toString();
  window.history.replaceState(
    null,
    "",
    qs ? `/admin/incidents?${qs}` : "/admin/incidents"
  );
}

export function IncidentsConsole({
  components,
  canPublish,
}: {
  components: ComponentDTO[];
  canPublish: boolean;
}) {
  const searchParams = useSearchParams();
  const statusFilter = searchParams.get("status") ?? "";
  const severityFilter = searchParams.get("severity") ?? "";
  const queryFilter = searchParams.get("q") ?? "";
  const page = Math.min(
    MAX_PAGE,
    Math.max(1, Math.floor(Number(searchParams.get("page") ?? "1")) || 1)
  );

  const [notice, setNotice] = useState<string | null>(null);
  const [expandedUpdateId, setExpandedUpdateId] = useState<string | null>(null);
  const [expandedPmId, setExpandedPmId] = useState<string | null>(null);

  const incidentsQuery = useQuery({
    queryKey: ["incidents", statusFilter, severityFilter, queryFilter, page],
    queryFn: () =>
      fetchIncidents({
        status: statusFilter,
        severity: severityFilter,
        q: queryFilter,
        page,
      }),
    placeholderData: keepPreviousData,
  });

  // The box keeps its own text; the URL follows once typing pauses.
  const [searchText, setSearchText] = useState(queryFilter);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const writtenQuery = useRef(queryFilter);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  useEffect(() => {
    const current = new URLSearchParams(window.location.search).get("q") ?? "";
    if (current !== writtenQuery.current) {
      // Changed by back, forward or a link and not by the search box.
      clearTimeout(searchTimer.current);
      writtenQuery.current = current;
      setSearchText(current);
    }
  }, [queryFilter]);

  function applySearch(text: string) {
    clearTimeout(searchTimer.current);
    const q = text.trim();
    if (q !== writtenQuery.current) {
      writtenQuery.current = q;
      updateParams({ q, page: "1" });
    }
  }

  function handleSearchChange(text: string) {
    setSearchText(text);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => applySearch(text), SEARCH_DEBOUNCE_MS);
  }

  function clearFilters() {
    clearTimeout(searchTimer.current);
    writtenQuery.current = "";
    setSearchText("");
    updateParams({ status: "", severity: "", q: "", page: "" });
  }

  const data = incidentsQuery.data;
  const lastPage = incidentsQuery.isPlaceholderData ? undefined : data?.totalPages;

  useEffect(() => {
    // For example after the only incident on the last page was resolved.
    if (lastPage !== undefined && page > lastPage) {
      updateParams({ page: String(lastPage) });
    }
  }, [page, lastPage]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Incidents &amp; Postmortems
        </h1>
        <p className="text-sm text-slate-500">
          Filters are synced to the URL so views remain bookmarkable and reload-safe.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      <CreateIncidentForm components={components} onCreated={setNotice} />

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => updateParams({ status: e.target.value, page: "1" })}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          {INCIDENT_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatStatusLabel(st)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => updateParams({ severity: e.target.value, page: "1" })}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All severities</option>
          {INCIDENT_SEVERITIES.map((sev) => (
            <option key={sev} value={sev}>
              {formatStatusLabel(sev)}
            </option>
          ))}
        </select>

        <input
          type="search"
          aria-label="Search incidents"
          placeholder="Search title or summary..."
          maxLength={120}
          value={searchText}
          onChange={(e) => handleSearchChange(e.target.value)}
          // Not later: a URL change while a clicked link is still loading
          // would make Next.js drop that navigation.
          onBlur={() => applySearch(searchText)}
          className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />

        {(statusFilter || severityFilter || searchText) && (
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="space-y-3">
        {incidentsQuery.isLoading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading incidents...
          </div>
        ) : incidentsQuery.isError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"
          >
            Failed to load incidents.
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No incidents match the current filters.
          </div>
        ) : (
          data.items.map((inc) => (
            <article
              key={inc.id}
              data-testid={`incident-row-${inc.id}`}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/incidents/${inc.id}`}
                      className="text-base font-semibold text-slate-900 hover:text-sky-700 hover:underline"
                    >
                      {inc.title}
                    </Link>
                    <StatusBadge value={inc.severity} />
                    <StatusBadge value={inc.status} />
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {inc.impactSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedUpdateId((prev) =>
                        prev === inc.id ? null : inc.id
                      )
                    }
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Update / Resolve
                  </button>
                  {(canPublish || !inc.postmortem?.published) && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPmId((prev) =>
                          prev === inc.id ? null : inc.id
                        )
                      }
                      className="rounded-md border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100"
                    >
                      {inc.postmortem ? "Edit Postmortem" : "Write Postmortem"}
                    </button>
                  )}
                  {inc.postmortem?.published && (
                    <Link
                      href={`/postmortems/${inc.postmortem.slug}`}
                      className="text-xs font-medium text-sky-700 hover:underline"
                    >
                      View public →
                    </Link>
                  )}
                </div>
              </div>

              {expandedUpdateId === inc.id && (
                <PostUpdatePanel
                  incident={inc}
                  onDone={(msg) => {
                    setNotice(msg);
                    setExpandedUpdateId(null);
                  }}
                />
              )}
              {expandedPmId === inc.id && (
                <PostmortemPanel
                  incident={inc}
                  canPublish={canPublish}
                  onDone={(msg) => {
                    setNotice(msg);
                    setExpandedPmId(null);
                  }}
                />
              )}
            </article>
          ))
        )}
      </div>

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>
            Page {data.page} of {data.totalPages} ({data.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => updateParams({ page: String(page - 1) })}
              className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= data.totalPages}
              onClick={() => updateParams({ page: String(page + 1) })}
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
