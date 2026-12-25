import { Suspense } from "react";
import { IncidentsConsole } from "@/components/admin/IncidentsConsole";
import { getCurrentUser } from "@/lib/auth";
import { canPublishPostmortems } from "@/lib/domain";
import { listComponents } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function AdminIncidentsPage() {
  const [components, user] = await Promise.all([
    listComponents(),
    getCurrentUser(),
  ]);

  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading incidents console...
        </div>
      }
    >
      <IncidentsConsole
        components={components}
        canPublish={user !== null && canPublishPostmortems(user.role)}
      />
    </Suspense>
  );
}
