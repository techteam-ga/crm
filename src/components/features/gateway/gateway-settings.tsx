"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  DetailItem,
  Radio,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  type GatewayConnectionResult,
  type GatewayMode,
  type GatewaySettingsView,
} from "@/lib/gateway-settings";

/**
 * Settings > Payment Gateway (FR-PGW-006 / FR-SET-007 / P39). ON / OFF and test / live only. The configuration status is a read-only indicator: no key
 * id, secret or webhook secret is ever shown, and there is NO field to enter one (credentials are server environment variables, SEC-07). Test
 * Connection (G15) runs a LOCAL adapter self-check (no Razorpay call) and is audited; it never reports a made-up success. Without the edit permission
 * the controls are not offered (the server and the database enforce the same rule).
 */
export function GatewaySettings({
  initial,
  canEdit,
}: {
  initial: GatewaySettingsView;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [mode, setMode] = useState<GatewayMode>(initial.mode);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<GatewayConnectionResult | null>(null);

  const cfg = initial.configuration;
  const modeConfigured = cfg[mode].configured;
  const dirty = enabled !== initial.enabled || mode !== initial.mode;
  const liveBlocked = enabled && mode === "live" && !cfg.live.configured;

  async function save() {
    setBusy(true);
    setError(null);
    setOk(false);
    try {
      await api("/settings/gateway", { method: "PUT", body: { enabled, mode } });
      setOk(true);
      setConfirm(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not reach the server.");
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    setTesting(true);
    setTest(null);
    setError(null);
    try {
      setTest(await api<GatewayConnectionResult>("/settings/gateway/test", { body: {} }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not reach the server.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      {ok && <Alert tone="success">Payment gateway settings saved.</Alert>}
      {!initial.enabled && (
        <Alert tone="warning" data-testid="gw-warn-disabled">
          <strong>The gateway is disabled.</strong> No online payment can be started. Manual payment
          entry is not affected.
        </Alert>
      )}
      {!cfg.test.configured && (
        <Alert tone="warning" data-testid="gw-warn-test-config">
          <strong>Test configuration is missing on the server.</strong> Even when enabled, online
          payments cannot be started in test mode until the server is configured.
        </Alert>
      )}
      {!cfg.live.configured && (
        <Alert tone="warning" data-testid="gw-warn-live-config">
          <strong>Live configuration is missing on the server.</strong> The gateway cannot be
          enabled in live mode until it is present.
        </Alert>
      )}
      <Card className="space-y-4">
        <CardHeader
          title="Payment Gateway"
          description="Turn online payments on or off and choose the mode. Manual payment entry always remains available."
          className="mb-0"
        />
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          <DetailItem label="Status">
            <span data-testid="gw-status">
              <Badge tone={initial.enabled ? "paid" : "blocked"}>
                {initial.enabled ? "Enabled" : "Disabled"}
              </Badge>
            </span>
          </DetailItem>
          <DetailItem label="Mode">
            <span data-testid="gw-mode" className="capitalize">
              {initial.mode}
            </span>
          </DetailItem>
          <DetailItem label="Test configuration">
            <span data-testid="gw-cfg-test">
              <Badge tone={cfg.test.configured ? "paid" : "pending"}>
                {cfg.test.configured ? "Configured" : "Not configured"}
              </Badge>
            </span>
          </DetailItem>
          <DetailItem label="Live configuration">
            <span data-testid="gw-cfg-live">
              <Badge tone={cfg.live.configured ? "paid" : "pending"}>
                {cfg.live.configured ? "Configured" : "Not configured"}
              </Badge>
            </span>
          </DetailItem>
        </dl>
        <p className="text-muted text-[13px]">
          Credentials are set on the server (environment variables) and are never shown, entered or
          stored here. This page only reports whether the server has them.
        </p>
      </Card>

      {canEdit ? (
        <Card className="space-y-4">
          <CardHeader title="Change settings" className="mb-0" />
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium">Online payments</legend>
            <div className="flex flex-wrap gap-4 text-[14px]">
              <Radio
                name="gw-enabled"
                id="gw-enabled-on"
                label="Enabled"
                checked={enabled}
                onChange={() => setEnabled(true)}
              />
              <Radio
                name="gw-enabled"
                id="gw-enabled-off"
                label="Disabled"
                checked={!enabled}
                onChange={() => setEnabled(false)}
              />
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium">Mode</legend>
            <div className="flex flex-wrap gap-4 text-[14px]">
              {(["test", "live"] as const).map((m) => (
                <Radio
                  key={m}
                  name="gw-mode"
                  id={`gw-mode-${m}`}
                  className="capitalize"
                  label={m}
                  checked={mode === m}
                  onChange={() => setMode(m)}
                />
              ))}
            </div>
            <p className="text-muted text-[12px]">
              Test mode is used until go-live. Live mode moves real money.
            </p>
          </fieldset>
          {enabled && !modeConfigured && !liveBlocked && (
            <Alert tone="warning">
              The server has no {mode} configuration, so enabling will not let anyone start an
              online payment yet.
            </Alert>
          )}
          {liveBlocked && (
            <Alert tone="error" data-testid="gw-live-blocked">
              Live mode cannot be enabled until the live configuration is present on the server.
            </Alert>
          )}
          <div className="flex justify-end">
            <Button
              disabled={!dirty || liveBlocked || busy}
              loading={busy}
              onClick={() => (enabled && mode === "live" ? setConfirm(true) : save())}
            >
              Save changes
            </Button>
          </div>
        </Card>
      ) : (
        <Alert tone="info" data-testid="gw-view-only">
          You can view the payment gateway settings but not change them.
        </Alert>
      )}

      <Card className="space-y-3" data-testid="gw-env-card">
        <CardHeader
          title="Server configuration"
          description="Which environment variables are set on the server. Values are never shown, entered or stored here."
          className="mb-0"
        />
        <ul className="divide-line divide-y text-[14px]">
          {initial.env.map((e) => (
            <li key={e.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <code className="text-[13px] [overflow-wrap:anywhere]">{e.name}</code>
              <span data-testid={`gw-env-${e.name}`} className="flex items-center gap-2">
                {e.value && <span className="text-muted text-[13px]">{e.value}</span>}
                <Badge tone={e.set ? "paid" : "pending"}>
                  {e.set ? (e.secret ? "Set (hidden)" : "Set") : "Not set"}
                </Badge>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="space-y-3">
        <CardHeader title="Test Connection" className="mb-0" />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            onClick={runTest}
            loading={testing}
            disabled={!canEdit || testing || !initial.testConnection.available}
            data-testid="gw-test-connection"
          >
            Test Connection
          </Button>
          <span className="text-muted text-[13px]" data-testid="gw-test-connection-note">
            {canEdit
              ? initial.testConnection.reason
              : "Only people who can edit these settings can run it."}
          </span>
        </div>
        {test && (
          <div data-testid="gw-test-result" className="space-y-2">
            <Alert tone={test.ok ? "success" : "error"}>
              <strong>{test.ok ? "Self-check passed." : "Self-check failed."}</strong>{" "}
              {test.message}
            </Alert>
            <ul className="text-[13px]">
              {test.checks.map((c) => (
                <li key={c.name} className="flex items-center gap-2">
                  <Badge tone={c.ok ? "paid" : "blocked"}>{c.ok ? "Pass" : "Fail"}</Badge>
                  {c.name}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={save}
        title="Enable live mode?"
        confirmLabel="Enable live gateway"
        danger
        loading={busy}
      >
        <p className="text-[14px]">
          Live mode processes <strong>real money</strong>. Confirm that the live configuration is
          intended before saving.
        </p>
      </ConfirmDialog>
    </div>
  );
}
