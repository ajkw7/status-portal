import { describe, expect, it } from "vitest";
import {
  canTransitionIncident,
  computeOverallStatus,
  escapeXml,
  parseActionItems,
  slugify,
} from "@/lib/domain";

describe("domain helpers", () => {
  it("computes overall status using highest severity", () => {
    expect(computeOverallStatus([])).toBe("operational");
    expect(computeOverallStatus(["operational", "operational"])).toBe(
      "operational"
    );
    expect(computeOverallStatus(["operational", "maintenance"])).toBe(
      "maintenance"
    );
    expect(
      computeOverallStatus(["maintenance", "degraded_performance"])
    ).toBe("degraded_performance");
    expect(
      computeOverallStatus(["degraded_performance", "partial_outage"])
    ).toBe("partial_outage");
    expect(computeOverallStatus(["partial_outage", "major_outage"])).toBe(
      "major_outage"
    );
  });

  it("enforces valid incident status transitions", () => {
    expect(canTransitionIncident("investigating", "identified")).toBe(true);
    expect(canTransitionIncident("monitoring", "resolved")).toBe(true);
    expect(canTransitionIncident("resolved", "investigating")).toBe(true);
    expect(canTransitionIncident("resolved", "monitoring")).toBe(false);
    expect(canTransitionIncident("resolved", "identified")).toBe(false);
  });

  it("slugifies titles safely", () => {
    expect(slugify("Postmortem: API Outage (US-East)!")).toBe(
      "postmortem-api-outage-us-east"
    );
    expect(slugify("   ")).toBe("item");
  });

  it("escapes XML special characters", () => {
    expect(escapeXml(`<tag attr="a&b">'c'</tag>`)).toBe(
      "&lt;tag attr=&quot;a&amp;b&quot;&gt;&apos;c&apos;&lt;/tag&gt;"
    );
  });

  it("parses valid action items and handles invalid JSON", () => {
    expect(parseActionItems("not-json")).toEqual([]);
    expect(
      parseActionItems(
        JSON.stringify([{ title: "Add alert", owner: "SRE", status: "done" }])
      )
    ).toEqual([{ title: "Add alert", owner: "SRE", status: "done" }]);
  });
});
