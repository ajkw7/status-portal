import { STATUS_PRIORITY, type ComponentStatus } from "./domain";

export const UPTIME_DAYS = 90;
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How much of the time spent in a status counts as available. Planned
 * maintenance and slow service are not downtime.
 */
const AVAILABILITY: Record<ComponentStatus, number> = {
  operational: 1,
  maintenance: 1,
  degraded_performance: 1,
  partial_outage: 0.7,
  major_outage: 0,
};

export interface UptimeDayDTO {
  day: string;
  /** Worst status of the UTC day; null when nothing is recorded for it. */
  status: ComponentStatus | null;
  uptimePct: number | null;
}

export interface StoredUptimeDay {
  day: string;
  status: ComponentStatus;
  uptimePct: number;
}

export interface StatusEvent {
  status: ComponentStatus;
  startedAt: number;
}

export function formatDay(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

export function uptimeWindowStart(now: number): number {
  return Math.floor(now / DAY_MS) * DAY_MS - (UPTIME_DAYS - 1) * DAY_MS;
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

/**
 * Uptime of the last 90 UTC dates, today included up to `now`.
 *
 * `events` are the status changes in the order they were recorded. Time before
 * the first one is described by the stored rows of older versions if there are
 * any, and otherwise has no data and does not count in the average.
 */
export function buildUptime(
  events: readonly StatusEvent[],
  storedDays: readonly StoredUptimeDay[],
  now: number
): { days: UptimeDayDTO[]; uptimePct: number } {
  const windowStart = uptimeWindowStart(now);
  const buckets = Array.from({ length: UPTIME_DAYS }, (_, i) => ({
    start: windowStart + i * DAY_MS,
    worst: null as ComponentStatus | null,
    coveredMs: 0,
    upMs: 0,
  }));

  function add(
    index: number,
    status: ComponentStatus,
    ms: number,
    availability: number
  ) {
    const bucket = buckets[index];
    if (!bucket) return;
    if (!bucket.worst || STATUS_PRIORITY[status] > STATUS_PRIORITY[bucket.worst]) {
      bucket.worst = status;
    }
    bucket.coveredMs += ms;
    bucket.upMs += ms * availability;
  }

  // A clock that was set back must not reorder the recorded changes.
  let previousStart = -Infinity;
  const starts = events.map((event) => {
    previousStart = Math.min(now, Math.max(previousStart, event.startedAt));
    return previousStart;
  });
  const recordingStart = starts[0] ?? now;

  const storedByDay = new Map(storedDays.map((row) => [row.day, row]));
  buckets.forEach((bucket, index) => {
    const end = Math.min(bucket.start + DAY_MS, now, recordingStart);
    const stored = storedByDay.get(formatDay(bucket.start));
    if (stored && end > bucket.start) {
      add(index, stored.status, end - bucket.start, stored.uptimePct / 100);
    }
  });

  events.forEach((event, i) => {
    const end = starts[i + 1] ?? now;
    let from = Math.max(starts[i] ?? now, windowStart);
    while (from < end) {
      const index = Math.floor((from - windowStart) / DAY_MS);
      const to = Math.min(end, windowStart + (index + 1) * DAY_MS);
      add(index, event.status, to - from, AVAILABILITY[event.status]);
      from = to;
    }
  });
  // The current status shows even if it began this very moment.
  const current = events.at(-1);
  if (current) {
    add(UPTIME_DAYS - 1, current.status, 0, 0);
  }

  const coveredMs = buckets.reduce((sum, b) => sum + b.coveredMs, 0);
  const upMs = buckets.reduce((sum, b) => sum + b.upMs, 0);
  return {
    days: buckets.map((b) => ({
      day: formatDay(b.start),
      status: b.worst,
      uptimePct: !b.worst
        ? null
        : round2(
            (b.coveredMs > 0 ? b.upMs / b.coveredMs : AVAILABILITY[b.worst]) * 100
          ),
    })),
    uptimePct: coveredMs > 0 ? round2((upMs / coveredMs) * 100) : 100,
  };
}
