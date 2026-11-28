"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";

export function ChangePasswordForm({ forced, minLength }: { forced: boolean; minLength: number }) {
  const router = useRouter();
  const [v, setV] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV((s) => ({ ...s, [k]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFields({});
    setLoading(true);
    try {
      const res = await api<{ redirectTo: string }>("/auth/change-password", { body: v });
      router.replace(res.redirectTo);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Could not reach the server. Please try again.");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {forced && (
        <Alert tone="warning">
          For your security you must choose a new password before you continue.
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <Field
        label={forced ? "Temporary password" : "Current password"}
        htmlFor="currentPassword"
        error={fields.currentPassword?.[0]}
      >
        <Input
          id="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          invalid={!!fields.currentPassword}
          value={v.currentPassword}
          onChange={set("currentPassword")}
        />
      </Field>
      <Field
        label="New password"
        htmlFor="newPassword"
        hint={`At least ${minLength} characters, with letters and numbers.`}
        error={fields.newPassword?.[0]}
      >
        <Input
          id="newPassword"
          type="password"
          autoComplete="new-password"
          required
          invalid={!!fields.newPassword}
          value={v.newPassword}
          onChange={set("newPassword")}
        />
      </Field>
      <Field
        label="Confirm new password"
        htmlFor="confirmPassword"
        error={fields.confirmPassword?.[0]}
      >
        <Input
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          invalid={!!fields.confirmPassword}
          value={v.confirmPassword}
          onChange={set("confirmPassword")}
        />
      </Field>
      <Button
        type="submit"
        className="w-full"
        loading={loading}
        disabled={!v.currentPassword || !v.newPassword || !v.confirmPassword}
      >
        Save Password
      </Button>
    </form>
  );
}
