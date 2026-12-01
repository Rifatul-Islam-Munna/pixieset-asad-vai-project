"use client";

import { useState, useTransition, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, FlaskConical, Loader2, Mail, RefreshCw, Send, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import {
  getAdminMailTestStatus,
  sendAdminTestEmail,
  type AdminMailTestStatus,
} from "@/actions/admin";
import { AdminResourceShell } from "@/components/dashboard/admin-resource-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type TestResult = Awaited<ReturnType<typeof sendAdminTestEmail>>;

export function AdminSystemTestingPage({ initialStatus }: { initialStatus: AdminMailTestStatus }) {
  const [status, setStatus] = useState(initialStatus);
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<TestResult | null>(null);
  const [pending, startTransition] = useTransition();

  const refreshStatus = () => {
    startTransition(async () => {
      try {
        setStatus(await getAdminMailTestStatus());
        toast.success("SMTP status refreshed");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not refresh SMTP status");
      }
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResult(null);
    startTransition(async () => {
      try {
        const response = await sendAdminTestEmail(email.trim());
        setResult(response);
        setStatus(response.smtp);
        if (response.sent) toast.success("SMTP accepted the test email");
        else toast.error(response.reason === "SMTP_NOT_CONFIGURED" ? "SMTP is not configured" : "SMTP could not send the test email");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Email test failed");
      }
    });
  };

  return (
    <AdminResourceShell
      active="system"
      title="System Testing"
      subtitle="Run a real email-delivery test through the backend SMTP configuration. This page currently focuses on email testing."
    >
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <section className="overflow-hidden rounded-2xl border border-[#e9e5ef] bg-white shadow-sm">
          <div className="flex items-start justify-between gap-4 border-b border-[#efedf2] p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#f2effa] text-[#6337d8]"><FlaskConical className="size-5" /></span>
              <div>
                <h2 className="text-lg font-semibold text-[#292431]">Send a test email</h2>
                <p className="mt-1 text-sm leading-6 text-[#817b89]">Send one real message using the same SMTP service used by password resets, login emails and customer notifications.</p>
              </div>
            </div>
            <Button type="button" variant="outline" onClick={refreshStatus} disabled={pending} className="h-9 shrink-0 rounded-lg px-3">
              <RefreshCw className={pending ? "size-4 animate-spin" : "size-4"} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
          <form onSubmit={submit} className="space-y-5 p-5 sm:p-6">
            <label className="grid gap-2">
              <span className="text-sm font-semibold text-[#393340]">Send test to</span>
              <div className="flex h-12 items-center gap-3 rounded-xl border border-[#e4e0e9] px-3 focus-within:border-[#9b83e5]">
                <Mail className="size-4 text-[#8b8495]" />
                <Input type="email" required maxLength={240} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="h-10 border-0 px-0 shadow-none focus-visible:ring-0" />
              </div>
              <span className="text-xs text-[#8b8492]">Use an inbox you can check. The test email is sent immediately.</span>
            </label>
            <Button type="submit" disabled={pending || !email.trim()} className="h-12 w-full rounded-xl bg-[#6337d8] text-white hover:bg-[#542dbd] sm:w-auto sm:px-6">
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              Send test email
            </Button>
          </form>
          {result && (
            <div className={`mx-5 mb-5 rounded-xl border p-4 sm:mx-6 ${result.sent ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"}`}>
              <div className="flex items-start gap-3">
                {result.sent ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-700" /> : <XCircle className="mt-0.5 size-5 shrink-0 text-rose-700" />}
                <div>
                  <p className={`font-semibold ${result.sent ? "text-emerald-800" : "text-rose-800"}`}>{result.sent ? "SMTP accepted the test message" : "Test email was not sent"}</p>
                  <p className={`mt-1 text-sm leading-6 ${result.sent ? "text-emerald-800" : "text-rose-800"}`}>{result.sent ? `A test email was accepted for ${result.recipient}. Check the inbox and spam folder.` : result.reason === "SMTP_NOT_CONFIGURED" ? "SMTP_HOST or SMTP_FROM is missing, or the SMTP configuration is incomplete." : "The SMTP server rejected or could not deliver the test message. Check the backend logs for the SMTP response."}</p>
                  <p className="mt-2 text-[11px] text-[#777]">Tested {new Date(result.testedAt).toLocaleString()}</p>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#e9e5ef] bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8b8492]">Backend configuration</p>
              <h2 className="mt-1 text-lg font-semibold text-[#292431]">SMTP status</h2>
            </div>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-bold uppercase ${status.configured ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              <span className={`size-1.5 rounded-full ${status.configured ? "bg-emerald-500" : "bg-rose-500"}`} />
              {status.configured ? "Configured" : "Not configured"}
            </span>
          </div>
          <div className="mt-5 divide-y divide-[#f0edf4]">
            <StatusLine label="SMTP host" value={status.host || "Not set"} />
            <StatusLine label="Port" value={status.port ? String(status.port) : "—"} />
            <StatusLine label="TLS / SSL" value={status.secure ? "Implicit TLS" : status.startTls ? "STARTTLS" : "Disabled"} />
            <StatusLine label="TLS required" value={status.requireTls ? "Yes" : "No"} />
            <StatusLine label="Authentication" value={status.authenticationEnabled ? "Enabled" : "Not enabled"} />
            <StatusLine label="Sender" value={status.from || "Not set"} />
          </div>
          <div className="mt-5 flex gap-2 rounded-xl bg-[#faf9fc] p-3 text-xs leading-5 text-[#77717f]">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#6337d8]" />
            <p>SMTP credentials are never displayed here. Configuration is read by the backend when it starts; after changing server environment variables, restart the backend and refresh this page.</p>
          </div>
        </section>
      </div>
      <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#e9e5ef] bg-white p-4 text-xs leading-5 text-[#817b89]">
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-[#8b8495]" />
        <p><strong className="text-[#514b59]">Delivery note:</strong> “SMTP accepted” means the mail server accepted the message for delivery. It does not guarantee inbox placement; check spam/junk and your provider&apos;s delivery logs if it does not arrive.</p>
      </div>
    </AdminResourceShell>
  );
}

function StatusLine({ label, value }: { label: string; value: string }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span className="text-[#817b89]">{label}</span><span className="max-w-[65%] break-all text-right font-semibold text-[#393340]">{value}</span></div>;
}
