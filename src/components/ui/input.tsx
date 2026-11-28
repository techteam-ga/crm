"use client";

import {
  createContext,
  useContext,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "@/lib/cn";

/** Lets Input / Select announce the hint or error of their <Field> (aria-describedby + aria-invalid). */
const FieldContext = createContext<{ describedBy?: string; invalid: boolean }>({ invalid: false });
/** For custom controls (e.g. SearchSelect) placed inside a <Field>. */
export const useFieldA11y = () => useContext(FieldContext);

export function Input({
  className,
  invalid,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  const f = useContext(FieldContext);
  const isInvalid = invalid || f.invalid;
  return (
    <input
      aria-invalid={isInvalid || undefined}
      aria-describedby={props["aria-describedby"] ?? f.describedBy}
      className={cn(
        "bg-card text-ink placeholder:text-muted disabled:bg-table-head focus:border-primary h-10 w-full rounded-lg border px-3 transition-[border-color,box-shadow] duration-150 disabled:opacity-70 md:h-9",
        isInvalid ? "border-alert" : "border-line",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Multi-line text (reasons, remarks, descriptions) with the same tokens as Input. When `maxLength` is set and the value is controlled, a
 * "used / max" counter is shown under the box (turns red at the limit). The browser stops input at `maxLength`; the server re-checks it.
 */
export function Textarea({
  className,
  invalid,
  showCount = true,
  rows = 3,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean; showCount?: boolean }) {
  const f = useContext(FieldContext);
  const isInvalid = invalid || f.invalid;
  const max = props.maxLength;
  const used = typeof props.value === "string" ? props.value.length : null;
  const counter = showCount && max != null && max > 0 && used != null;
  return (
    <div className="w-full">
      <textarea
        rows={rows}
        aria-invalid={isInvalid || undefined}
        aria-describedby={props["aria-describedby"] ?? f.describedBy}
        className={cn(
          "bg-card text-ink placeholder:text-muted disabled:bg-table-head focus:border-primary block w-full rounded-lg border px-3 py-2 transition-[border-color,box-shadow] duration-150 disabled:opacity-70",
          isInvalid ? "border-alert" : "border-line",
          className,
        )}
        {...props}
      />
      {counter && (
        <p
          className={cn("mt-1 text-right text-[12px]", used >= max ? "text-alert-ink" : "text-muted")}
          aria-live="polite"
        >
          {used}/{max}
        </p>
      )}
    </div>
  );
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  const f = useContext(FieldContext);
  return (
    <select
      aria-invalid={f.invalid || undefined}
      aria-describedby={props["aria-describedby"] ?? f.describedBy}
      className={cn(
        "border-line bg-card text-ink disabled:bg-table-head focus:border-primary h-10 w-full rounded-lg border px-3 transition-[border-color,box-shadow] duration-150 disabled:opacity-70 md:h-9",
        className,
      )}
      {...props}
    />
  );
}

/** Label + control + hint/error. The message is linked to the control; errors are announced (role=alert). */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  const msgId = useId();
  const hasMsg = Boolean(error || hint);
  return (
    <FieldContext.Provider
      value={{ describedBy: hasMsg ? msgId : undefined, invalid: Boolean(error) }}
    >
      <div className="space-y-1.5">
        <label htmlFor={htmlFor} className="text-label text-ink block">
          {label}
        </label>
        {children}
        {error ? (
          <p id={msgId} role="alert" className="text-alert-ink text-[13px]">
            {error}
          </p>
        ) : hint ? (
          <p id={msgId} className="text-muted text-[13px]">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}
