import Link from "next/link";
import { redirect } from "next/navigation";
import { Activity } from "lucide-react";
import { LoginForm } from "@/components/LoginForm";
import { getCurrentUser } from "@/lib/auth";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/admin");
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex flex-col items-center text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">
            Operator Console Sign In
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage service status, incidents, and postmortems.
          </p>
        </div>

        <LoginForm />

        {process.env.NODE_ENV !== "production" && (
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <p className="mb-1 font-medium text-slate-700">
              Seeded local accounts:
            </p>
            {DEMO_ACCOUNTS.map((account) => (
              <p key={account.email} className="font-mono">
                {account.email} / {account.password}
              </p>
            ))}
          </div>
        )}

        <p className="text-center text-xs text-slate-500">
          <Link href="/" className="hover:text-slate-900 hover:underline">
            ← Return to public status page
          </Link>
        </p>
      </div>
    </div>
  );
}
