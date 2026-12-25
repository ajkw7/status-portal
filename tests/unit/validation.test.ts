import { describe, expect, it } from "vitest";
import {
  createIncidentSchema,
  incidentFilterSchema,
  loginSchema,
  updateComponentSchema,
  upsertPostmortemSchema,
} from "@/lib/validation";

describe("validation schemas", () => {
  it("validates login credentials", () => {
    expect(
      loginSchema.safeParse({ email: "admin@status.local", password: "pw" })
        .success
    ).toBe(true);
    expect(
      loginSchema.safeParse({ email: "not-an-email", password: "" }).success
    ).toBe(false);
  });

  it("validates component status updates", () => {
    expect(
      updateComponentSchema.safeParse({ status: "partial_outage" }).success
    ).toBe(true);
    expect(updateComponentSchema.safeParse({ status: "broken" }).success).toBe(
      false
    );
  });

  it("validates incident creation payloads", () => {
    expect(
      createIncidentSchema.safeParse({
        title: "API Errors",
        severity: "major",
        impactSummary: "502 errors in EU region",
        message: "Investigating gateway errors.",
        componentIds: ["comp-api"],
      }).success
    ).toBe(true);
    expect(
      createIncidentSchema.safeParse({
        title: "A",
        severity: "invalid",
        impactSummary: "x",
        message: "y",
      }).success
    ).toBe(false);
  });

  it("coerces pagination filter parameters", () => {
    const parsed = incidentFilterSchema.parse({ page: "2", pageSize: "15" });
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(15);
  });

  it("validates postmortem payloads", () => {
    expect(
      upsertPostmortemSchema.safeParse({
        title: "Postmortem: Outage",
        summary: "Short summary text",
        rootCause: "Config regression",
        impactDetails: "Limited impact for 15 minutes",
        published: true,
        actionItems: [{ title: "Add guard", owner: "SRE", status: "open" }],
      }).success
    ).toBe(true);
  });
});
