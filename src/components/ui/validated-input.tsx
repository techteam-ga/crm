"use client";

import { useState } from "react";
import { fieldError, sanitize, type FieldKind } from "@/lib/validators";
import { Field, Input } from "./input";

const INPUT_PROPS: Record<
  FieldKind,
  {
    inputMode: "numeric" | "text" | "email" | "tel" | "decimal";
    maxLength: number;
    placeholder: string;
    autoCapitalize?: string;
    autoComplete?: string;
    type?: string;
  }
> = {
  name: { inputMode: "text", maxLength: 120, placeholder: "Full name", autoCapitalize: "words", autoComplete: "name" },
  place: { inputMode: "text", maxLength: 80, placeholder: "", autoCapitalize: "words" },
  ifsc: { inputMode: "text", maxLength: 11, placeholder: "HDFC0001234", autoCapitalize: "characters" },
  bankAccount: { inputMode: "numeric", maxLength: 20, placeholder: "6-20 digit account number" },
  sponsorCode: { inputMode: "text", maxLength: 11, placeholder: "SP-1A2B3C4D", autoCapitalize: "characters" },
  // type "text" (not "number"): no spinner / scroll changes / exponent input; the sanitiser keeps digits and one dot.
  money: { inputMode: "decimal", maxLength: 15, placeholder: "0.00" },
  mobile: { inputMode: "numeric", maxLength: 16, placeholder: "10-digit mobile number", type: "tel" },
  aadhaar: { inputMode: "numeric", maxLength: 14, placeholder: "1234 5678 9012" },
  pan: { inputMode: "text", maxLength: 10, placeholder: "ABCDE1234F", autoCapitalize: "characters" },
  gstin: {
    inputMode: "text",
    maxLength: 15,
    placeholder: "27ABCDE1234F1Z0",
    autoCapitalize: "characters",
  },
  utr: {
    inputMode: "text",
    maxLength: 22,
    placeholder: "12-22 letters / digits",
    autoCapitalize: "characters",
  },
  bankRef: { inputMode: "text", maxLength: 30, placeholder: "UTR / cheque / bank reference" },
  email: { inputMode: "email", maxLength: 254, placeholder: "name@example.com", type: "email" },
  pincode: { inputMode: "numeric", maxLength: 6, placeholder: "6-digit PIN code" },
};

/**
 * A labelled input that only lets through characters that can be valid for its kind (digits for mobile / Aadhaar, A-Z0-9 upper-case for PAN /
 * GSTIN / UTR) and shows the same validation message the server would return, once the user leaves the field (or immediately for a server error).
 * The value passed to `onChange` is the sanitised text.
 */
export function ValidatedField({
  kind,
  id,
  label,
  value,
  onChange,
  required = false,
  serverError,
  hint,
  disabled,
  placeholder,
  onBlur,
  readOnly,
}: {
  kind: FieldKind;
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  serverError?: string;
  hint?: string;
  disabled?: boolean;
  /** Overrides the per-kind placeholder. */
  placeholder?: string;
  /** Called after the field marks itself touched (e.g. to verify a Sponsor Code on the server). */
  onBlur?: () => void;
  readOnly?: boolean;
}) {
  const [touched, setTouched] = useState(false);
  const p = INPUT_PROPS[kind];
  const local = touched ? fieldError(kind, value, required) : null;
  return (
    <Field label={label} htmlFor={id} error={serverError ?? local ?? undefined} hint={hint}>
      <Input
        id={id}
        name={id}
        type={p.type ?? "text"}
        inputMode={p.inputMode}
        maxLength={p.maxLength}
        placeholder={placeholder ?? (p.placeholder || undefined)}
        autoCapitalize={p.autoCapitalize}
        autoComplete={p.autoComplete ?? "off"}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={value}
        onChange={(e) => onChange(sanitize(kind, e.target.value))}
        onBlur={() => {
          setTouched(true);
          onBlur?.();
        }}
      />
    </Field>
  );
}

/** True when every listed field is valid (empty optional fields are valid). Used to keep Save disabled while a field is wrong. */
export function allValid(entries: Array<[FieldKind, string, boolean?]>): boolean {
  return entries.every(([k, v, req]) => fieldError(k, v, req ?? false) === null);
}
