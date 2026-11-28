"use client";

import { Check, Eye, EyeOff, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  Field,
  Input,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { MIN_DOB, dobError, isValidSponsorCode, latestAdultDob } from "@/lib/validators";

/**
 * Public Join Form (FR-ASC-005) — 3 steps: Sponsor → Your details → Your login. Opening the Share Link (/join?code=SP-XXXXXXXX) pre-fills and
 * verifies the Sponsor Code and locks it. On submit the applicant gets a login that can sign in at once to follow the application (owner decision
 * 2026-11-21, OI-12). Server validation is the authority; this form only guides.
 */
const STEPS = ["Sponsor", "Your details", "Your login"] as const;
const LOGIN_RE = /^[a-z0-9._-]{4,32}$/;
const LOGIN_HINT = "4-32 characters: letters, numbers, dot, underscore or hyphen.";

export function JoinForm({ initialCode }: { initialCode: string }) {
  const fromLink = isValidSponsorCode(initialCode);
  const [step, setStep] = useState(0);
  const [v, setV] = useState({
    sponsorCode: initialCode.toUpperCase(),
    fullName: "",
    mobile: "",
    email: "",
    dateOfBirth: "",
    city: "",
    state: "",
    loginId: "",
    password: "",
    confirmPassword: "",
  });
  const [codeState, setCodeState] = useState<"idle" | "checking" | "valid" | "invalid">(
    fromLink ? "checking" : "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const setVal = (k: keyof typeof v) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setVal(k)(k === "loginId" ? e.target.value.toLowerCase().replace(/\s/g, "") : e.target.value);
  const dobMsg = dobError(v.dateOfBirth);

  async function checkCode(code = v.sponsorCode.trim()) {
    if (!code) return setCodeState("idle");
    if (!isValidSponsorCode(code)) return setCodeState("invalid");
    setCodeState("checking");
    try {
      const r = await api<{ valid: boolean }>(`/sponsor/${encodeURIComponent(code)}`, {
        method: "GET",
      });
      setCodeState(r.valid ? "valid" : "invalid");
    } catch {
      setCodeState("idle");
    }
  }
  // a code from the Share Link is verified once on load (state is only set when the answer arrives)
  useEffect(() => {
    if (!fromLink) return;
    let live = true;
    api<{ valid: boolean }>(`/sponsor/${encodeURIComponent(initialCode.toUpperCase())}`, {
      method: "GET",
    })
      .then((r) => live && setCodeState(r.valid ? "valid" : "invalid"))
      .catch(() => live && setCodeState("idle"));
    return () => {
      live = false;
    };
  }, [fromLink, initialCode]);

  const stepOk = [
    codeState === "valid",
    !dobMsg &&
      allValid([
        ["name", v.fullName, true],
        ["mobile", v.mobile, true],
        ["email", v.email],
        ["place", v.city],
        ["place", v.state],
      ]),
    LOGIN_RE.test(v.loginId) && v.password.length >= 8 && v.password === v.confirmPassword,
  ];
  // the step a server field error belongs to, so the applicant is taken straight back to it
  const stepOf = (f: string) =>
    f === "sponsorCode" ? 0 : ["loginId", "password", "confirmPassword"].includes(f) ? 2 : 1;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step < 2) {
      if (stepOk[step]) setStep(step + 1);
      return;
    }
    if (!stepOk.every(Boolean) || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const r = await api<{ loginId: string }>("/associates/join", {
        body: {
          sponsorCode: v.sponsorCode,
          fullName: v.fullName,
          mobile: v.mobile,
          email: v.email.trim() || null,
          dateOfBirth: v.dateOfBirth || null,
          city: v.city.trim() || null,
          state: v.state.trim() || null,
          loginId: v.loginId,
          password: v.password,
          confirmPassword: v.confirmPassword,
        },
      });
      setDone(r.loginId);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        const f = err.fields ?? {};
        setFields(f);
        const first = Object.keys(f)[0];
        if (first) setStep(stepOf(first));
      } else setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div data-testid="join-done" className="space-y-4">
        <Alert tone="success">
          Your application has been submitted. Your sponsor or a senior in the team will review it.
        </Alert>
        <div className="bg-page rounded-lg p-4 text-[14px]">
          <p className="text-muted text-[13px]">Your User ID</p>
          <p className="font-mono text-[18px] font-semibold" data-testid="join-login-id">
            {done}
          </p>
          <p className="text-muted mt-2 text-[13px]">
            Sign in any time with this User ID and the password you chose to check your status. Once
            you are approved, you complete your profile (KYC, bank details, nominee) and your
            associate account becomes active.
          </p>
        </div>
        <Link href="/login" className={cn(buttonVariants(), "w-full")} data-testid="join-signin">
          Sign in to track your application
        </Link>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4" noValidate aria-label="Join form">
      <ol className="flex items-center gap-2" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2">
            <span
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold",
                i < step
                  ? "bg-primary text-white"
                  : i === step
                    ? "bg-accent text-ink"
                    : "bg-line text-muted",
              )}
            >
              {i < step ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
            </span>
            <span
              className={cn(
                "truncate text-[12px]",
                i === step ? "text-ink font-semibold" : "text-muted",
              )}
            >
              {label}
            </span>
          </li>
        ))}
      </ol>
      {error && <Alert tone="error">{error}</Alert>}

      {step === 0 && (
        <div className="space-y-4" data-testid="join-step-sponsor">
          <ValidatedField
            kind="sponsorCode"
            id="jf-code"
            label="Sponsor Code"
            required
            value={v.sponsorCode}
            onChange={(val) => {
              setVal("sponsorCode")(val);
              if (codeState !== "idle") setCodeState("idle");
            }}
            onBlur={() => checkCode()}
            readOnly={fromLink && codeState === "valid"}
            serverError={
              fields.sponsorCode?.[0] ??
              (codeState === "invalid" ? "This Sponsor Code is not valid." : undefined)
            }
            hint={
              codeState === "checking"
                ? "Checking…"
                : codeState === "valid"
                  ? undefined
                  : "The code shared by the person who invited you."
            }
          />
          {codeState === "valid" && (
            <Alert tone="success" data-testid="join-code-ok">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" aria-hidden /> Sponsor Code verified. You will join
                this sponsor&apos;s team.
              </span>
            </Alert>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4" data-testid="join-step-details">
          <ValidatedField
            kind="name"
            id="jf-name"
            label="Full name"
            required
            value={v.fullName}
            onChange={setVal("fullName")}
            serverError={fields.fullName?.[0]}
          />
          <ValidatedField
            kind="mobile"
            id="jf-mobile"
            label="Mobile number"
            required
            value={v.mobile}
            onChange={setVal("mobile")}
            serverError={fields.mobile?.[0]}
          />
          <ValidatedField
            kind="email"
            id="jf-email"
            label="Email (optional)"
            value={v.email}
            onChange={setVal("email")}
            serverError={fields.email?.[0]}
          />
          <Field
            label="Date of birth (optional)"
            htmlFor="jf-dob"
            error={fields.dateOfBirth?.[0] ?? dobMsg ?? undefined}
          >
            <Input
              id="jf-dob"
              type="date"
              min={MIN_DOB}
              max={latestAdultDob()}
              value={v.dateOfBirth}
              onChange={set("dateOfBirth")}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <ValidatedField
              kind="place"
              id="jf-city"
              label="City (optional)"
              value={v.city}
              onChange={setVal("city")}
              serverError={fields.city?.[0]}
            />
            <ValidatedField
              kind="place"
              id="jf-state"
              label="State (optional)"
              value={v.state}
              onChange={setVal("state")}
              serverError={fields.state?.[0]}
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4" data-testid="join-step-login">
          <Field
            label="Choose a User ID"
            htmlFor="jf-login"
            error={
              fields.loginId?.[0] ??
              (v.loginId && !LOGIN_RE.test(v.loginId) ? LOGIN_HINT : undefined)
            }
            hint={`You will sign in with this. ${LOGIN_HINT}`}
          >
            <Input
              id="jf-login"
              required
              maxLength={32}
              value={v.loginId}
              onChange={set("loginId")}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
          </Field>
          <Field
            label="Password"
            htmlFor="jf-pass"
            error={fields.password?.[0]}
            hint="At least 8 characters, with letters and numbers."
          >
            <div className="relative">
              <Input
                id="jf-pass"
                type={show ? "text" : "password"}
                required
                maxLength={128}
                value={v.password}
                onChange={set("password")}
                autoComplete="new-password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="text-muted hover:text-ink absolute inset-y-0 right-0 flex w-10 items-center justify-center"
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <Field
            label="Confirm password"
            htmlFor="jf-pass2"
            error={
              fields.confirmPassword?.[0] ??
              (v.confirmPassword && v.confirmPassword !== v.password
                ? "The passwords do not match."
                : undefined)
            }
          >
            <Input
              id="jf-pass2"
              type={show ? "text" : "password"}
              required
              maxLength={128}
              value={v.confirmPassword}
              onChange={set("confirmPassword")}
              autoComplete="new-password"
            />
          </Field>
        </div>
      )}

      <div className="flex gap-2">
        {step > 0 && (
          <Button type="button" variant="outline" onClick={() => setStep(step - 1)} disabled={busy}>
            Back
          </Button>
        )}
        <Button type="submit" loading={busy} disabled={!stepOk[step]} className="flex-1">
          {step < 2 ? "Continue" : "Submit application"}
        </Button>
      </div>
      <p className="text-muted text-center text-[13px]">
        Already applied?{" "}
        <Link href="/login" className="text-primary font-medium hover:underline">
          Sign in to check your status
        </Link>
      </p>
    </form>
  );
}
