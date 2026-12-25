import { describe, expect, it } from "vitest";
import { buildUptime, DAY_MS, formatDay } from "@/lib/uptime";

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 5, 30, 12);
const TODAY = Date.UTC(2026, 5, 30);

describe("buildUptime", () => {
  it("returns the last 90 UTC dates, oldest first", () => {
    const { days } = buildUptime([], [], NOW);
    expect(days).toHaveLength(90);
    expect(days[0]?.day).toBe(formatDay(TODAY - 89 * DAY_MS));
    expect(days[89]?.day).toBe("2026-06-30");
  });

  it("derives worst status and availability of each day", () => {
    const { days, uptimePct } = buildUptime(
      [
        { status: "operational", startedAt: TODAY - 200 * DAY_MS },
        { status: "major_outage", startedAt: TODAY - 2 * DAY_MS + 18 * HOUR },
        { status: "operational", startedAt: TODAY - DAY_MS + 6 * HOUR },
      ],
      [],
      NOW
    );
    expect(days[86]).toMatchObject({ status: "operational", uptimePct: 100 });
    expect(days[87]).toMatchObject({ status: "major_outage", uptimePct: 75 });
    expect(days[88]).toMatchObject({ status: "major_outage", uptimePct: 75 });
    expect(days[89]).toMatchObject({ status: "operational", uptimePct: 100 });
    // 12 hours down in 89.5 days.
    expect(uptimePct).toBe(99.44);
  });

  it("measures today only up to now", () => {
    const { days } = buildUptime(
      [
        { status: "operational", startedAt: TODAY - DAY_MS },
        { status: "major_outage", startedAt: NOW - 3 * HOUR },
      ],
      [],
      NOW
    );
    expect(days[89]).toMatchObject({ status: "major_outage", uptimePct: 75 });
  });

  it("does not count maintenance and slow service as downtime", () => {
    const { days, uptimePct } = buildUptime(
      [
        { status: "maintenance", startedAt: TODAY - 2 * DAY_MS },
        { status: "degraded_performance", startedAt: TODAY - DAY_MS },
        { status: "partial_outage", startedAt: TODAY },
      ],
      [],
      NOW
    );
    expect(days[87]).toMatchObject({ status: "maintenance", uptimePct: 100 });
    expect(days[88]).toMatchObject({
      status: "degraded_performance",
      uptimePct: 100,
    });
    expect(days[89]).toMatchObject({ status: "partial_outage", uptimePct: 70 });
    expect(uptimePct).toBe(94);
  });

  it("has no data before the first record and leaves it out of the average", () => {
    const { days, uptimePct } = buildUptime(
      [{ status: "major_outage", startedAt: NOW - HOUR }],
      [],
      NOW
    );
    expect(days[88]).toEqual({
      day: "2026-06-29",
      status: null,
      uptimePct: null,
    });
    expect(uptimePct).toBe(0);
  });

  it("uses stored days before the first record and mixes the day it began", () => {
    const { days } = buildUptime(
      [{ status: "major_outage", startedAt: TODAY - DAY_MS + 12 * HOUR }],
      [
        { day: "2026-06-28", status: "partial_outage", uptimePct: 96.2 },
        { day: "2026-06-29", status: "operational", uptimePct: 100 },
        { day: "2026-06-30", status: "operational", uptimePct: 100 },
      ],
      NOW
    );
    expect(days[87]).toMatchObject({ status: "partial_outage", uptimePct: 96.2 });
    expect(days[88]).toMatchObject({ status: "major_outage", uptimePct: 50 });
    expect(days[89]).toMatchObject({ status: "major_outage", uptimePct: 0 });
  });

  it("shows a status that began this very moment", () => {
    const { days } = buildUptime(
      [
        { status: "operational", startedAt: TODAY },
        { status: "major_outage", startedAt: NOW },
      ],
      [],
      NOW
    );
    expect(days[89]).toMatchObject({ status: "major_outage", uptimePct: 100 });
  });
});
