# Status Portal

> **Live Demo:** [https://ajkw7.github.io/status-portal/](https://ajkw7.github.io/status-portal/) — interactive client-side preview with sample data, 90-day uptime bars, incident timelines, postmortems, and an Operator Console persisted in `localStorage`.

Full-stack **Public Status Page + Incident & Postmortem Portal** built with **Next.js (App Router)**, **TypeScript**, **TanStack Query**, **Drizzle ORM (SQLite / libSQL)**, **Tailwind CSS**, **Vitest**, and **Playwright**.

## Architecture

- **Public SSR routes (unauthenticated, Server Components):**
  - `/` — Overall status banner, active incidents, grouped components with 90-day uptime bars, recent resolved incidents, and published postmortems.
  - `/incidents/[id]` — Full incident detail and chronological update timeline.
  - `/postmortems/[slug]` — Published postmortem report (summary, root cause, impact, action items).
  - `/api/v1/status.json` — Machine-readable JSON status snapshot.
  - `/rss.xml` — RSS 2.0 feed with one item per incident update and per published postmortem.
- **Operator console (cookie session auth + TanStack Query):**
  - `/admin` — Component status controls with optimistic updates, automatic rollback on API failure, and background refresh.
  - `/admin/incidents` — URL-synced filter state (`status`, `severity`, `q`, `page`), create/update/resolve incident lifecycle, and postmortem publisher.
  - `/admin/audit` — Paginated audit log of operator actions. Admins only.

## Quick Start

On Windows PowerShell where `npm.ps1` is blocked, use `npm.cmd` and `npx.cmd`.

```sh
npm install
npm run db:seed
npm run dev
```

Open `http://127.0.0.1:3000`.

To try the production build over plain http, set `COOKIE_SECURE=false` in `.env` first. Otherwise the browser may drop the session cookie and signing in leads back to the login page.

```sh
npm run build
npm start
```

### Seeded Local Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| Admin | `admin@status.local` | `AdminPass123!` |
| Operator | `operator@status.local` | `OperatorPass123!` |

The login page shows these accounts only outside production. `npm run db:seed` refuses to add them when `NODE_ENV=production`, or when the database already has other users, unless `ALLOW_DEMO_SEED=true`. In production the server logs a warning at startup for each demo account that still has its published password.

### User Accounts

```sh
npm run user:set -- --email you@example.com --role admin --name "Your Name"
```

This creates the user, or changes the password (and role or name, if given) of an existing one and signs that user out everywhere. The password needs at least 12 characters. The command asks for it, or takes it from the environment variable `STATUS_PORTAL_PASSWORD`.

There are two roles. `operator` is the default for new users.

| | Operator | Admin |
| :--- | :--- | :--- |
| Set component statuses, create and update incidents | yes | yes |
| Write postmortem drafts | yes | yes |
| Publish postmortems, change or withdraw published ones | no | yes |
| Read the audit log | no | yes |

## Configuration

Set these in the environment or in `.env`. The server, `db:seed` and `user:set` all read the same files.

| Variable | Default | Meaning |
| :--- | :--- | :--- |
| `DATABASE_URL` | `file:./data/status-portal.db` | SQLite / libSQL database. |
| `PUBLIC_BASE_URL` | address the server listens on | Public address of the site, for example `https://status.example.com`. Used for links in the RSS feed. Set it in every deployment. |
| `COOKIE_SECURE` | `true` in production, else `false` | Whether session cookies are sent over https only. Set it to `false` only to run a production build over plain http. |
| `TRUSTED_PROXY_HOPS` | `0` | Number of your own reverse proxies that append to `X-Forwarded-For`. Needed to limit login attempts per client address. |
| `ALLOW_DEMO_SEED` | `false` | Lets `db:seed` add the demo data and accounts anywhere. |

Failed logins are limited to 10 in 5 minutes per account. With `TRUSTED_PROXY_HOPS` set, the limits are 10 per account and client address, 50 per account and 30 per client address. A browser that has signed in to an account before has its own allowance, so somebody guessing passwords cannot lock its owner out. The counters are kept in the database, so a restart does not reset them. Accounts and addresses are only stored there as hashes, and entries older than 5 minutes are deleted at the next login attempt.

## How Status and Uptime Are Calculated

- The overall status is the worst of all component statuses and all active incidents. A minor incident counts as degraded performance, a major one as a partial outage, a critical one as a major outage.
- Every change of a component status is recorded with its time, whether it is made directly or through an incident. An incident that leaves the component statuses alone does not change the uptime.
- Each bar shows the worst status of one UTC day. A major outage counts as 0% available and a partial outage as 70%. Degraded performance and maintenance count as available.
- The percentage is weighted by time. Today counts only up to now.
- Days before the first record show "No data" and do not count, for example for a component that is newer than 90 days. In `status.json` their `status` and `uptimePct` are `null`.
- Databases from before this record existed are upgraded at the first start. Their stored `daily_uptime` rows stay in place and describe the days before recording began.

## Verification & Testing

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```
