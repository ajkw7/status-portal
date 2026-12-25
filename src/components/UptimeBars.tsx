import type { ComponentStatus } from "@/lib/domain";
import { formatStatusLabel } from "@/lib/domain";
import type { UptimeDayDTO } from "@/lib/queries";

const BAR_COLOR: Record<ComponentStatus, string> = {
  operational: "bg-emerald-500 hover:bg-emerald-600",
  degraded_performance: "bg-amber-400 hover:bg-amber-500",
  partial_outage: "bg-orange-500 hover:bg-orange-600",
  major_outage: "bg-rose-500 hover:bg-rose-600",
  maintenance: "bg-sky-400 hover:bg-sky-500",
};

export function UptimeBars({
  days,
  uptime90dPct,
}: {
  days: UptimeDayDTO[];
  uptime90dPct: number;
}) {
  return (
    <div className="mt-3">
      <div
        className="flex h-7 items-stretch gap-[2px]"
        role="img"
        aria-label={`90-day uptime history: ${uptime90dPct.toFixed(2)}%`}
      >
        {days.map((day) => (
          <div
            key={day.day}
            title={
              day.status && day.uptimePct !== null
                ? `${day.day}: ${formatStatusLabel(day.status)} (${day.uptimePct.toFixed(2)}%)`
                : `${day.day}: No data`
            }
            className={`flex-1 rounded-[2px] transition-colors ${
              day.status ? BAR_COLOR[day.status] : "bg-slate-200 hover:bg-slate-300"
            }`}
          />
        ))}
      </div>
      <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
        <span>90 days ago</span>
        <span className="font-mono font-medium text-slate-700">
          {uptime90dPct.toFixed(2)}% uptime
        </span>
        <span>Today</span>
      </div>
    </div>
  );
}
