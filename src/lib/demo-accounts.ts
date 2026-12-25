/** Publicly known sign-ins of the demo data. Never rely on them in production. */
export const DEMO_ACCOUNTS = [
  {
    id: "user-admin",
    email: "admin@status.local",
    name: "Jordan Reyes",
    role: "admin",
    password: "AdminPass123!",
  },
  {
    id: "user-operator",
    email: "operator@status.local",
    name: "Morgan Lin",
    role: "operator",
    password: "OperatorPass123!",
  },
] as const;
