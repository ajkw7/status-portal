import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role", { enum: ["admin", "operator"] }).notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const components = sqliteTable("components", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  groupName: text("group_name").notNull(),
  description: text("description").notNull(),
  status: text("status", {
    enum: [
      "operational",
      "degraded_performance",
      "partial_outage",
      "major_outage",
      "maintenance",
    ],
  }).notNull(),
  displayOrder: integer("display_order").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
});

export const incidents = sqliteTable("incidents", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  status: text("status", {
    enum: ["investigating", "identified", "monitoring", "resolved"],
  }).notNull(),
  severity: text("severity", {
    enum: ["minor", "major", "critical", "maintenance"],
  }).notNull(),
  impactSummary: text("impact_summary").notNull(),
  createdById: text("created_by_id")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  resolvedAt: integer("resolved_at"),
});

export const incidentComponents = sqliteTable(
  "incident_components",
  {
    incidentId: text("incident_id")
      .notNull()
      .references(() => incidents.id, { onDelete: "cascade" }),
    componentId: text("component_id")
      .notNull()
      .references(() => components.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.incidentId, table.componentId] })]
);

export const incidentUpdates = sqliteTable("incident_updates", {
  id: text("id").primaryKey(),
  incidentId: text("incident_id")
    .notNull()
    .references(() => incidents.id, { onDelete: "cascade" }),
  status: text("status", {
    enum: ["investigating", "identified", "monitoring", "resolved"],
  }).notNull(),
  message: text("message").notNull(),
  createdById: text("created_by_id")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at").notNull(),
});

export const postmortems = sqliteTable("postmortems", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  incidentId: text("incident_id")
    .notNull()
    .unique()
    .references(() => incidents.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  rootCause: text("root_cause").notNull(),
  impactDetails: text("impact_details").notNull(),
  actionItemsJson: text("action_items_json").notNull(),
  published: integer("published", { mode: "boolean" }).notNull().default(false),
  publishedAt: integer("published_at"),
  updatedAt: integer("updated_at").notNull(),
});

export const dailyUptime = sqliteTable(
  "daily_uptime",
  {
    id: text("id").primaryKey(),
    componentId: text("component_id")
      .notNull()
      .references(() => components.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    status: text("status", {
      enum: [
        "operational",
        "degraded_performance",
        "partial_outage",
        "major_outage",
        "maintenance",
      ],
    }).notNull(),
    uptimePct: real("uptime_pct").notNull(),
  },
  (table) => [
    uniqueIndex("daily_uptime_component_day_idx").on(
      table.componentId,
      table.day
    ),
  ]
);

export const componentStatusEvents = sqliteTable(
  "component_status_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    componentId: text("component_id")
      .notNull()
      .references(() => components.id, { onDelete: "cascade" }),
    status: text("status", {
      enum: [
        "operational",
        "degraded_performance",
        "partial_outage",
        "major_outage",
        "maintenance",
      ],
    }).notNull(),
    startedAt: integer("started_at").notNull(),
  },
  (table) => [
    index("component_status_events_started_idx").on(
      table.componentId,
      table.startedAt
    ),
  ]
);

export const knownDevices = sqliteTable("known_devices", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: integer("created_at").notNull(),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  actorId: text("actor_id")
    .notNull()
    .references(() => users.id),
  actorEmail: text("actor_email").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  detailsJson: text("details_json").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    attemptId: text("attempt_id").notNull(),
    keyHash: text("key_hash").notNull(),
    attemptedAt: integer("attempted_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.attemptId, table.keyHash] }),
    index("login_attempts_key_idx").on(table.keyHash, table.attemptedAt),
    index("login_attempts_time_idx").on(table.attemptedAt),
  ]
);
