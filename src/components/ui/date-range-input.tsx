"use client";

import { useEffect, useState, type InputHTMLAttributes } from "react";
import { dateRangeBounds, dateRangeError } from "@/lib/finance-form-rules";
import { Input } from "./input";

/**
 * One end of a "from / to" date filter on a plain GET form. Drop-in for `<Input type="date">`: it links itself to its partner input (by id)
 * so "from" can never be after "to" — the browser's min / max pickers follow the other value, and a typed reversed range is refused by the
 * form's built-in validation with a visible message on the "to" end. The server simply returns no rows for a reversed range.
 */
export function DateRangeInput({
  edge,
  pairId,
  id,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> & {
  id: string;
  edge: "from" | "to";
  /** id of the other end of the range */
  pairId: string;
}) {
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const self = document.getElementById(id) as HTMLInputElement | null;
    const other = document.getElementById(pairId) as HTMLInputElement | null;
    if (!self || !other) return;
    const [fromEl, toEl] = edge === "from" ? [self, other] : [other, self];
    const sync = () => {
      const b = dateRangeBounds(fromEl.value, toEl.value);
      if (b.fromMax) fromEl.max = b.fromMax;
      else fromEl.removeAttribute("max");
      if (b.toMin) toEl.min = b.toMin;
      else toEl.removeAttribute("min");
      const err = dateRangeError(fromEl.value, toEl.value);
      toEl.setCustomValidity(err ?? "");
      if (edge === "to") setMsg(err);
    };
    sync();
    fromEl.addEventListener("input", sync);
    toEl.addEventListener("input", sync);
    fromEl.addEventListener("change", sync);
    toEl.addEventListener("change", sync);
    return () => {
      fromEl.removeEventListener("input", sync);
      toEl.removeEventListener("input", sync);
      fromEl.removeEventListener("change", sync);
      toEl.removeEventListener("change", sync);
    };
  }, [edge, id, pairId]);

  return (
    <>
      <Input id={id} type="date" invalid={!!msg} {...props} />
      {msg && (
        <p role="alert" className="text-alert-ink mt-1 text-[13px]" data-testid={`${id}-range-error`}>
          {msg}
        </p>
      )}
    </>
  );
}
