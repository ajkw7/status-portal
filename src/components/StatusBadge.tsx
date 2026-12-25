import { formatStatusLabel } from "@/lib/domain";

const STYLE_MAP: Record<string, { bg: string; text: string; dot: string }> = {
  operational: {
    bg: "bg-emerald-50 border-emerald-200",
    text: "text-emerald-800",
    dot: "bg-emerald-500",
  },
  degraded_performance: {
    bg: "bg-amber-50 border-amber-200",
    text: "text-amber-800",
    dot: "bg-amber-500",
  },
  partial_outage: {
    bg: "bg-orange-50 border-orange-200",
    text: "text-orange-800",
    dot: "bg-orange-500",
  },
  major_outage: {
    bg: "bg-rose-50 border-rose-200",
    text: "text-rose-800",
    dot: "bg-rose-500",
  },
  maintenance: {
    bg: "bg-sky-50 border-sky-200",
    text: "text-sky-800",
    dot: "bg-sky-500",
  },
  investigating: {
    bg: "bg-rose-50 border-rose-200",
    text: "text-rose-800",
    dot: "bg-rose-500",
  },
  identified: {
    bg: "bg-amber-50 border-amber-200",
    text: "text-amber-800",
    dot: "bg-amber-500",
  },
  monitoring: {
    bg: "bg-sky-50 border-sky-200",
    text: "text-sky-800",
    dot: "bg-sky-500",
  },
  resolved: {
    bg: "bg-emerald-50 border-emerald-200",
    text: "text-emerald-800",
    dot: "bg-emerald-500",
  },
  minor: {
    bg: "bg-amber-50 border-amber-200",
    text: "text-amber-800",
    dot: "bg-amber-500",
  },
  major: {
    bg: "bg-orange-50 border-orange-200",
    text: "text-orange-800",
    dot: "bg-orange-500",
  },
  critical: {
    bg: "bg-rose-50 border-rose-200",
    text: "text-rose-800",
    dot: "bg-rose-600",
  },
  open: {
    bg: "bg-slate-100 border-slate-200",
    text: "text-slate-700",
    dot: "bg-slate-400",
  },
  in_progress: {
    bg: "bg-sky-50 border-sky-200",
    text: "text-sky-800",
    dot: "bg-sky-500",
  },
  done: {
    bg: "bg-emerald-50 border-emerald-200",
    text: "text-emerald-800",
    dot: "bg-emerald-500",
  },
};

export function StatusBadge({ value }: { value: string }) {
  const style = STYLE_MAP[value] ?? {
    bg: "bg-slate-100 border-slate-200",
    text: "text-slate-700",
    dot: "bg-slate-400",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.bg} ${style.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {formatStatusLabel(value)}
    </span>
  );
}
