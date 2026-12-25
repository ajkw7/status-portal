"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import {
  COMPONENT_STATUSES,
  formatStatusLabel,
  type ComponentStatus,
} from "@/lib/domain";
import type { ComponentDTO } from "@/lib/queries";

async function fetchComponents(): Promise<ComponentDTO[]> {
  const response = await fetch("/api/components", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Failed to load components");
  }
  const data = (await response.json()) as { components: ComponentDTO[] };
  return data.components;
}

async function patchComponentStatus(input: {
  id: string;
  status: ComponentStatus;
}): Promise<ComponentDTO> {
  const response = await fetch(`/api/components/${input.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: input.status }),
  });
  const data = (await response.json()) as {
    component?: ComponentDTO;
    error?: string;
  };
  if (!response.ok || !data.component) {
    throw new Error(data.error ?? "Failed to update component status");
  }
  return data.component;
}

export function ComponentsControlPanel({
  initialComponents,
}: {
  initialComponents: ComponentDTO[];
}) {
  const queryClient = useQueryClient();
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const componentsQuery = useQuery({
    queryKey: ["components"],
    queryFn: fetchComponents,
    initialData: initialComponents,
    refetchInterval: 30_000,
  });

  const updateMutation = useMutation({
    mutationFn: patchComponentStatus,
    onMutate: async (variables) => {
      setMutationError(null);
      setStatusNotice(null);
      await queryClient.cancelQueries({ queryKey: ["components"] });
      const previous = queryClient.getQueryData<ComponentDTO[]>(["components"]);
      queryClient.setQueryData<ComponentDTO[]>(["components"], (current) =>
        (current ?? []).map((comp) =>
          comp.id === variables.id
            ? { ...comp, status: variables.status, updatedAt: Date.now() }
            : comp
        )
      );
      return { previous };
    },
    onError: (err, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["components"], context.previous);
      }
      setMutationError(
        err instanceof Error
          ? `${err.message}. Reverted to previous status.`
          : "Update failed. Reverted to previous status."
      );
    },
    onSuccess: (updated) => {
      setStatusNotice(
        `Updated ${updated.name} to ${formatStatusLabel(updated.status)}.`
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["components"] });
      void queryClient.invalidateQueries({ queryKey: ["audit"] });
    },
  });

  const list = componentsQuery.data ?? [];

  return (
    <section aria-labelledby="manage-components-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1
            id="manage-components-heading"
            className="text-xl font-semibold tracking-tight text-slate-900"
          >
            Component Status Controls
          </h1>
          <p className="text-sm text-slate-500">
            Updates apply optimistically and roll back automatically if the API
            fails.
          </p>
        </div>
        <span className="text-xs text-slate-500">
          {componentsQuery.isFetching ? "Refreshing..." : "Auto-refreshes every 30s"}
        </span>
      </div>

      {mutationError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {mutationError}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {statusNotice}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="divide-y divide-slate-100">
          {list.map((comp) => (
            <div
              key={comp.id}
              data-testid={`component-row-${comp.slug}`}
              className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
            >
              <div className="min-w-[220px] flex-1">
                <div className="flex items-center gap-2.5">
                  <span className="font-medium text-slate-900">{comp.name}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {comp.groupName}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">{comp.description}</p>
              </div>

              <div className="flex items-center gap-3">
                <StatusBadge value={comp.status} />
                <label className="sr-only" htmlFor={`status-${comp.slug}`}>
                  Status for {comp.name}
                </label>
                <select
                  id={`status-${comp.slug}`}
                  aria-label={`Status for ${comp.name}`}
                  value={comp.status}
                  onChange={(e) =>
                    updateMutation.mutate({
                      id: comp.id,
                      status: e.target.value as ComponentStatus,
                    })
                  }
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 shadow-xs focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
                >
                  {COMPONENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {formatStatusLabel(status)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
