"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";

export function LoginForm({ reason }: { reason?: string }) {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api<{ redirectTo: string }>("/auth/login", { body: { userId, password } });
      router.replace(res.redirectTo);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not reach the server. Please try again.",
      );
      setPassword("");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {reason === "timeout" && !error && (
        <Alert tone="info">
          You were signed out after a period of inactivity. Please sign in again.
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="User ID" htmlFor="userId">
        <Input
          id="userId"
          name="userId"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
        />
      </Field>
      <Field label="Password" htmlFor="password">
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            required
            className="pr-11"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
            className="text-muted hover:text-ink absolute top-1/2 right-2 -translate-y-1/2 rounded p-1.5 transition-colors"
          >
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </Field>
      <Button
        type="submit"
        className="w-full md:h-10"
        loading={loading}
        disabled={!userId || !password}
      >
        Login
      </Button>
    </form>
  );
}
