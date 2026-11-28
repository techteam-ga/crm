/**
 * Bounded request-body reading (Week 3E hardening). The limit is enforced WHILE the body streams in, so an oversized body is never fully buffered, and
 * before any JSON parsing, signature work or database access. The raw bytes are preserved exactly: the body is decoded as STRICT UTF-8 with the BOM
 * kept (`fatal` + `ignoreBOM`), so re-encoding the returned string yields byte-for-byte the bytes that arrived (an HMAC over the string equals an HMAC
 * over the wire bytes). A body that is not valid UTF-8 is refused rather than silently altered.
 */
export type BodyReadResult =
  | { ok: true; text: string; bytes: number }
  | { ok: false; status: 400 | 413; code: "TOO_LARGE" | "BAD_REQUEST" };

/** What the client DECLARED. `invalid` = present but not a plain decimal number. Free: no body is read. */
export function declaredLength(headers: Headers): number | null | "invalid" {
  const v = headers.get("content-length");
  if (v === null) return null;
  return /^\d{1,12}$/.test(v.trim()) ? Number(v.trim()) : "invalid";
}

export const isJsonContentType = (headers: Headers): boolean =>
  /^application\/json\s*(;.*)?$/i.test(headers.get("content-type") ?? "");

export async function readBoundedText(
  req: { headers: Headers; body: ReadableStream<Uint8Array> | null },
  maxBytes: number,
): Promise<BodyReadResult> {
  const declared = declaredLength(req.headers);
  if (declared === "invalid") return { ok: false, status: 400, code: "BAD_REQUEST" };
  if (declared !== null && declared > maxBytes) {
    await req.body?.cancel().catch(() => undefined);
    return { ok: false, status: 413, code: "TOO_LARGE" };
  }
  if (!req.body) return { ok: true, text: "", bytes: 0 };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, code: "TOO_LARGE" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, code: "BAD_REQUEST" };
  }
  if (declared !== null && total !== declared)
    return { ok: false, status: 400, code: "BAD_REQUEST" };
  const buf = Buffer.concat(chunks, total);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    return { ok: false, status: 400, code: "BAD_REQUEST" };
  }
  if (Buffer.byteLength(text, "utf8") !== total)
    return { ok: false, status: 400, code: "BAD_REQUEST" };
  return { ok: true, text, bytes: total };
}

/** True if a top-level key appears more than once in a JSON object text (ambiguous: JSON.parse would silently keep the last). Scans only; never throws. */
export function hasDuplicateTopLevelKeys(text: string): boolean {
  const seen = new Set<string>();
  let depth = 0;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      let s = "";
      while (j < n && text[j] !== '"') {
        if (text[j] === "\\") {
          s += text[j] + (text[j + 1] ?? "");
          j += 2;
        } else s += text[j++];
      }
      let k = j + 1;
      while (k < n && /\s/.test(text[k])) k++;
      if (depth === 1 && text[k] === ":") {
        if (seen.has(s)) return true;
        seen.add(s);
      }
      i = j + 1;
      continue;
    }
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
    i++;
  }
  return false;
}
