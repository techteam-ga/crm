"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useFieldA11y } from "./input";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";

export type SearchSelectOption = {
  value: string;
  /** Main line (also what the box shows once chosen). */
  label: string;
  /** Optional second line (customer, status…). Searched too. */
  hint?: string;
  /** Extra words that should match but are not shown. */
  keywords?: string;
  disabled?: boolean;
};

/** Every space-separated word of the query must appear somewhere in label / hint / keywords (case-insensitive). */
export function matchesQuery(o: SearchSelectOption, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = `${o.label} ${o.hint ?? ""} ${o.keywords ?? ""}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Rendering is capped so a long list stays fast; the user narrows with the search. */
const RENDER_CAP = 60;


/**
 * Searchable single-select (ARIA combobox + listbox). Filters the options already loaded on the client: it never calls an API.
 * Controlled (`value` + `onChange`) or uncontrolled (`defaultValue`); with `name` it also posts the value in a plain <form> (GET filters).
 * `clearLabel` adds a first option with value "" (e.g. "All projects").
 */
export function SearchSelect({
  id,
  name,
  options,
  value: controlled,
  defaultValue = "",
  onChange,
  placeholder = "Search…",
  clearLabel,
  emptyText = "No matches",
  disabled,
  invalid,
  className,
  "aria-describedby": describedBy,
  "data-testid": testId,
}: {
  id: string;
  name?: string;
  options: SearchSelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  clearLabel?: string;
  emptyText?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  "aria-describedby"?: string;
  "data-testid"?: string;
}) {
  const listId = useId();
  const field = useFieldA11y();
  const isInvalid = invalid || field.invalid;
  const [inner, setInner] = useState(defaultValue);
  // A same-route navigation (e.g. filter Reset) keeps this component mounted: follow a new defaultValue.
  const [seenDefault, setSeenDefault] = useState(defaultValue);
  if (seenDefault !== defaultValue) {
    setSeenDefault(defaultValue);
    setInner(defaultValue);
  }
  const value = controlled ?? inner;
  const all = useMemo<SearchSelectOption[]>(
    () => (clearLabel ? [{ value: "", label: clearLabel }, ...options] : options),
    [clearLabel, options],
  );
  const selected = all.find((o) => o.value === value && (o.value !== "" || clearLabel));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => all.filter((o) => matchesQuery(o, query)), [all, query]);
  const shown = matches.slice(0, RENDER_CAP);
  const hidden = matches.length - shown.length;

  // Close when focus / a click goes elsewhere.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Keep the highlighted option in view while using the arrow keys.
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function choose(o: SearchSelectOption) {
    if (o.disabled) return;
    if (controlled === undefined) setInner(o.value);
    onChange?.(o.value);
    setOpen(false);
    setQuery("");
  }

  function openList() {
    if (disabled) return;
    setQuery("");
    const idx = all.findIndex((o) => o.value === value);
    setActive(Math.max(0, Math.min(idx, RENDER_CAP - 1)));
    setOpen(true);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return openList();
      if (shown.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a + step + shown.length) % shown.length);
    } else if (e.key === "Enter") {
      if (open) {
        e.preventDefault(); // never submit the surrounding form while choosing
        const o = shown[active];
        if (o) choose(o);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery("");
      }
    } else if (e.key === "Tab") {
      setOpen(false);
      setQuery("");
    }
  }

  const activeId = open && shown[active] ? `${listId}-${active}` : undefined;

  return (
    <div ref={rootRef} className={cn("relative w-full", className)} data-testid={testId}>
      {name && <input type="hidden" name={name} value={value} />}
      <div className="relative">
        <Search
          className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
          aria-hidden
        />
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          aria-invalid={isInvalid || undefined}
          aria-describedby={describedBy ?? field.describedBy}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={selected ? selected.label : placeholder}
          value={open ? query : (selected?.label ?? "")}
          onFocus={openList}
          onClick={() => !open && openList()}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            if (!open) setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className={cn(
            "bg-card text-ink placeholder:text-muted disabled:bg-table-head focus:border-primary h-10 w-full truncate rounded-lg border pr-9 pl-9 transition-[border-color,box-shadow] duration-150 disabled:opacity-70 md:h-9",
            isInvalid ? "border-alert" : "border-line",
            open && selected && "placeholder:text-ink/70",
          )}
        />
        {selected && selected.value !== "" && !disabled && !open && clearLabel !== undefined ? (
          <button
            type="button"
            className="text-muted hover:text-ink absolute top-1/2 right-2 -translate-y-1/2 rounded p-1"
            aria-label="Clear selection"
            onClick={() => choose(all[0])}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : (
          <ChevronDown
            className={cn(
              "text-muted pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 transition-transform",
              open && "rotate-180",
            )}
            aria-hidden
          />
        )}
      </div>
      {open && (
        <div className="border-line bg-card absolute right-0 left-0 z-30 mt-1 overflow-hidden rounded-lg border shadow-lg">
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            className="max-h-72 overflow-y-auto overscroll-contain py-1"
          >
            {shown.length === 0 && (
              <li className="text-muted px-3 py-2.5 text-[13px]" role="presentation">
                {emptyText}
              </li>
            )}
            {shown.map((o, i) => {
              const isSel = o.value === value && !!selected;
              return (
                <li
                  key={o.value || "__all"}
                  id={`${listId}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  onPointerDown={(e) => e.preventDefault()} // keep focus in the input
                  onPointerEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                  className={cn(
                    "flex cursor-pointer items-start gap-2 px-3 py-2 text-[14px]",
                    i === active && "bg-primary-soft",
                    o.disabled && "cursor-not-allowed opacity-50",
                  )}
                >
                  <Check
                    className={cn(
                      "text-primary mt-0.5 h-4 w-4 shrink-0",
                      isSel ? "opacity-100" : "opacity-0",
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="text-ink block">{o.label}</span>
                    {o.hint && <span className="text-muted block text-[12px]">{o.hint}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {hidden > 0 && (
            <p className="border-line text-muted border-t px-3 py-1.5 text-[12px]" aria-live="polite">
              Showing {shown.length} of {matches.length}. Type to narrow the list.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
