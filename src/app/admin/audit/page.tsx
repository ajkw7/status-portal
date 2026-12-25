import { AuditLogTable } from "@/components/admin/AuditLogTable";
import { getCurrentUser } from "@/lib/auth";
import { canReadAuditLog } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function AdminAuditPage() {
  const user = await getCurrentUser();
  if (!user || !canReadAuditLog(user.role)) {
    return (
      <p className="text-sm text-slate-600">
        Only admins can read the audit log.
      </p>
    );
  }
  return <AuditLogTable />;
}
