"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, Mail, ShieldCheck, LockKeyhole } from "lucide-react";
import { finishReset, requestResetOtp, verifyResetOtp } from "@/actions/password-recovery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AuthCms, BrandSettings } from "@/lib/home-cms";

export function ForgotPasswordPageClient({ auth, brand }: { auth: AuthCms; brand: BrandSettings }) {
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [step, setStep] = useState<"email" | "otp" | "new-password" | "done">("email");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (step !== "otp" || resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [step, resendSeconds]);

  const submitEmail = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await requestResetOtp(email.trim());
      if (result.error) { setError(result.error.message); return; }
      setOtp("");
      setResendSeconds(60);
      setStep("otp");
    });
  };

  const submitOtp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await verifyResetOtp(email.trim(), otp);
      if (result.error) { setError(result.error.message); return; }
      setStep("new-password");
    });
  };

  const submitNewPassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (newPassword.length < 8) { setError("Use at least 8 characters for your new password."); return; }
    if (newPassword !== confirmPassword) { setError("The passwords do not match."); return; }
    startTransition(async () => {
      const result = await finishReset(email.trim(), otp, newPassword);
      if (result.error) { setError(result.error.message); return; }
      setStep("done");
    });
  };

  const resendCode = () => {
    if (resendSeconds > 0 || pending) return;
    setError("");
    startTransition(async () => {
      const result = await requestResetOtp(email.trim());
      if (result.error) { setError(result.error.message); return; }
      setOtp("");
      setResendSeconds(60);
    });
  };
  const logoUrl = brand.logoUrl?.trim() || brand.brandImageUrl?.trim() || "";
  const brandText = brand.brandText?.trim() || "Gallerista";

  return (
    <main className="min-h-screen bg-[#f7f6f3] px-4 py-4 text-[#111] sm:px-7 sm:py-7 lg:px-10 lg:py-10">
      <div className="mx-auto grid min-h-[calc(100vh-2rem)] max-w-[1435px] overflow-hidden rounded-[18px] bg-white shadow-[0_22px_70px_rgba(31,25,18,.08)] sm:min-h-[calc(100vh-3.5rem)] lg:grid-cols-[41%_59%]">
        <section className="flex flex-col px-7 py-7 sm:px-12 sm:py-10 lg:px-14 xl:px-16">
          <Link href="/" className="inline-flex w-fit items-center">
            {logoUrl ? <img src={logoUrl} alt="" className="h-11 w-auto max-w-[220px] object-contain" /> : <span className="font-heading text-xl font-semibold tracking-[0.14em]">{brandText}</span>}
          </Link>

          <div className="flex flex-1 items-center py-10">
            <div className="w-full max-w-[460px]">
              <div className="mb-8 flex items-center gap-2 text-[11px] font-semibold text-[#8a8790]">
                {["Email", "Verify code", "New password"].map((label, index) => {
                  const active = (step === "email" && index === 0) || (step === "otp" && index === 1) || (step === "new-password" && index === 2) || step === "done";
                  return <div key={label} className="flex flex-1 items-center gap-2">
                    <span className={`grid size-7 shrink-0 place-items-center rounded-full ${active ? "bg-[#6337d8] text-white" : "bg-[#f0eef3] text-[#8a8790]"}`}>{index + 1}</span>
                    <span className="hidden sm:inline">{label}</span>
                    {index < 2 && <span className="h-px flex-1 bg-[#e8e5ed]" />}
                  </div>;
                })}
              </div>

              {step === "email" && <form onSubmit={submitEmail}>
                <p className="text-[17px] font-medium text-[#5f35c8]">Account recovery</p>
                <h1 className="mt-3 font-serif text-[38px] leading-[1.08] tracking-[-.025em] sm:text-[42px]">Forgot your password?</h1>
                <p className="mt-4 max-w-[410px] text-[16px] leading-7 text-[#69686d]">Enter your account email. We&apos;ll send you a 6-digit code to reset your password.</p>
                <label className="mt-8 grid gap-2.5">
                  <span className="text-[15px] font-medium">Email address</span>
                  <div className="flex h-[60px] items-center rounded-[9px] border border-[#dedde1] bg-white px-4 focus-within:border-[#6f43d6] focus-within:ring-2 focus-within:ring-[#6f43d6]/10">
                    <Mail className="mr-4 size-5 text-[#747378]" />
                    <Input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" placeholder="you@example.com" required className="h-12 rounded-none border-0 px-0 text-[16px] shadow-none focus-visible:ring-0" />
                  </div>
                </label>
                <Button className="mt-8 h-[62px] w-full rounded-[8px] bg-gradient-to-r from-[#4f24bd] to-[#823bd9] text-[16px] font-semibold text-white shadow-[0_12px_28px_rgba(95,53,200,.24)] hover:opacity-95" disabled={pending}>
                  {pending ? <Loader2 className="size-5 animate-spin" /> : "Send verification code"}
                  {!pending && <ArrowRight className="size-5" />}
                </Button>
                <Link href="/login" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#5f35c8] hover:text-[#4b28aa]"><ArrowLeft className="size-4" />Back to login</Link>
              </form>}

              {step === "otp" && <form onSubmit={submitOtp}>
                <p className="text-[17px] font-medium text-[#5f35c8]">Check your inbox</p>
                <h1 className="mt-3 font-serif text-[38px] leading-[1.08] tracking-[-.025em] sm:text-[42px]">Enter your 6-digit code</h1>
                <p className="mt-4 text-[15px] leading-6 text-[#69686d]">If an account exists for <strong className="text-[#333]">{email}</strong>, a code has been sent. It expires in 30 minutes.</p>
                <label className="mt-8 grid gap-2.5">
                  <span className="text-[15px] font-medium">Verification code</span>
                  <Input value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" required className="h-[62px] text-center text-[26px] font-semibold tracking-[.55em]" />
                </label>
                <Button className="mt-7 h-[60px] w-full rounded-[8px] bg-gradient-to-r from-[#4f24bd] to-[#823bd9] text-[16px] font-semibold text-white" disabled={pending || otp.length !== 6}>
                  {pending ? <Loader2 className="size-5 animate-spin" /> : "Verify code"}
                  {!pending && <ArrowRight className="size-5" />}
                </Button>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <button type="button" onClick={resendCode} disabled={pending || resendSeconds > 0} className="font-semibold text-[#6337d8] disabled:text-[#aaa]">
                    {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : "Resend code"}
                  </button>
                  <button type="button" onClick={() => { setStep("email"); setError(""); }} className="text-[#777] hover:text-[#6337d8]">Change email</button>
                </div>
              </form>}

              {step === "new-password" && <form onSubmit={submitNewPassword}>
                <p className="text-[17px] font-medium text-[#5f35c8]">Almost there</p>
                <h1 className="mt-3 font-serif text-[38px] leading-[1.08] tracking-[-.025em] sm:text-[42px]">Create a new password</h1>
                <p className="mt-4 text-[15px] leading-6 text-[#69686d]">Choose a new password with at least 8 characters.</p>
                <label className="mt-7 grid gap-2.5">
                  <span className="text-[14px] font-medium">New password</span>
                  <div className="flex h-[58px] items-center rounded-[9px] border border-[#dedde1] bg-white px-4 focus-within:border-[#6f43d6]">
                    <LockKeyhole className="mr-3 size-5 text-[#747378]" />
                    <Input type="password" autoComplete="new-password" minLength={8} maxLength={80} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required className="h-12 border-0 px-0 shadow-none focus-visible:ring-0" />
                  </div>
                </label>
                <label className="mt-5 grid gap-2.5">
                  <span className="text-[14px] font-medium">Confirm new password</span>
                  <div className="flex h-[58px] items-center rounded-[9px] border border-[#dedde1] bg-white px-4 focus-within:border-[#6f43d6]">
                    <ShieldCheck className="mr-3 size-5 text-[#747378]" />
                    <Input type="password" autoComplete="new-password" minLength={8} maxLength={80} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required className="h-12 border-0 px-0 shadow-none focus-visible:ring-0" />
                  </div>
                </label>
                <Button className="mt-7 h-[60px] w-full rounded-[8px] bg-gradient-to-r from-[#4f24bd] to-[#823bd9] text-[16px] font-semibold text-white" disabled={pending}>
                  {pending ? <Loader2 className="size-5 animate-spin" /> : "Save new password"}
                  {!pending && <ArrowRight className="size-5" />}
                </Button>
                <button type="button" onClick={() => { setStep("otp"); setError(""); }} className="mt-5 text-sm font-semibold text-[#6337d8] hover:underline">Back to verification code</button>
              </form>}

              {step === "done" && <div>
                <div className="grid size-14 place-items-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 className="size-7" /></div>
                <h1 className="mt-5 font-serif text-[38px] leading-[1.08] tracking-[-.025em] sm:text-[42px]">Password updated</h1>
                <p className="mt-4 text-[16px] leading-7 text-[#69686d]">Your password has been changed successfully. You can now sign in with your new password.</p>
                <Button asChild className="mt-8 h-[58px] w-full bg-[#6337d8] text-white hover:bg-[#542dbd]"><Link href="/login">Return to login</Link></Button>
              </div>}

              {error && <p role="alert" className="mt-5 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-600">{error}</p>}
            </div>
          </div>
        </section>

        <section className="relative hidden min-h-[760px] overflow-hidden rounded-l-[18px] lg:block">
          <img src={auth.loginImageUrl} alt="Photography gallery" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/35 to-black/85" />
          <div className="absolute inset-x-0 bottom-0 p-12 text-white xl:p-14">
            <p className="font-serif text-6xl leading-none text-[#b69b69]">“</p>
            <h2 className="mt-1 max-w-[520px] font-serif text-[34px] leading-[1.08] tracking-[-.02em]">Back to your workspace in just a few steps.</h2>
            <p className="mt-4 max-w-[500px] text-[17px] leading-7 text-white/75">Verify your email with a one-time code, choose a new password, and sign in again.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
