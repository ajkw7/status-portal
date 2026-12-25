import { z } from "zod";
import {
  COMPONENT_STATUSES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
} from "./domain";

export const loginSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
});

export const updateComponentSchema = z.object({
  status: z.enum(COMPONENT_STATUSES),
  description: z.string().trim().min(1).max(300).optional(),
});

export const createIncidentSchema = z.object({
  title: z.string().trim().min(3).max(160),
  status: z.enum(INCIDENT_STATUSES).default("investigating"),
  severity: z.enum(INCIDENT_SEVERITIES),
  impactSummary: z.string().trim().min(5).max(1000),
  message: z.string().trim().min(5).max(2000),
  componentIds: z.array(z.string().min(1)).max(20).default([]),
  applyComponentStatus: z.enum(COMPONENT_STATUSES).optional(),
});

export const updateIncidentSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
  message: z.string().trim().min(3).max(2000),
  restoreComponentsOnResolve: z.boolean().optional(),
  /** The status the author of the update saw. Required to reopen. */
  expectedStatus: z.enum(INCIDENT_STATUSES).optional(),
});

export const actionItemSchema = z.object({
  title: z.string().trim().min(1).max(240),
  owner: z.string().trim().min(1).max(100),
  status: z.enum(["open", "in_progress", "done"]),
});

export const upsertPostmortemSchema = z.object({
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().min(5).max(2000),
  rootCause: z.string().trim().min(5).max(4000),
  impactDetails: z.string().trim().min(5).max(2000),
  actionItems: z.array(actionItemSchema).max(30).default([]),
  published: z.boolean().default(false),
  /**
   * `updatedAt` of the postmortem that was edited, null when writing a new one.
   * Required to change an existing postmortem.
   */
  expectedUpdatedAt: z.number().int().nullable().optional(),
});

export const incidentFilterSchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(INCIDENT_SEVERITIES).optional(),
  componentId: z.string().trim().min(1).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
