import { createHash, randomUUID } from "node:crypto";
import { KYC_ALLOWED_TYPES, KYC_MAX_BYTES, type KycMime } from "@/lib/customers";

/**
 * Server-side upload validation. Nothing the browser sends is trusted: the filename, the declared MIME type and the
 * extension are only cross-checks; the CONTENT (magic bytes) decides the type. Allowlist = technical safeguard (see lib/customers.ts).
 */
const EXT: Record<KycMime, { ext: "pdf" | "jpg" | "png"; accepted: string[] }> = {
  "application/pdf": { ext: "pdf", accepted: ["pdf"] },
  "image/jpeg": { ext: "jpg", accepted: ["jpg", "jpeg"] },
  "image/png": { ext: "png", accepted: ["png"] },
};

export function sniffMime(b: Uint8Array): KycMime | null {
  const startsWith = (sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  return null;
}

/** Display-only name: basename, no separators / control / bidi characters, bounded. It is NEVER used to build a storage path. */
export function sanitizeFilename(raw: string): string {
  const base = (raw ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/[\t\n\r]+/g, " ")
    .replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  const cut = cleaned.slice(0, 150).trim();
  return cut.length > 0 ? cut : "document";
}

export type UploadInput = { name: string; declaredType?: string | null; bytes: Uint8Array };
export type UploadCheck =
  | {
      ok: true;
      mime: KycMime;
      ext: "pdf" | "jpg" | "png";
      safeName: string;
      size: number;
      sha256: string;
    }
  | {
      ok: false;
      code:
        | "EMPTY_FILE"
        | "FILE_TOO_LARGE"
        | "UNSUPPORTED_TYPE"
        | "TYPE_MISMATCH"
        | "EXTENSION_MISMATCH";
      message: string;
    };

export function validateUpload(f: UploadInput): UploadCheck {
  const size = f.bytes.byteLength;
  if (size === 0) return { ok: false, code: "EMPTY_FILE", message: "The file is empty." };
  if (size > KYC_MAX_BYTES)
    return { ok: false, code: "FILE_TOO_LARGE", message: "The file is larger than 5 MB." };

  const mime = sniffMime(f.bytes);
  if (!mime)
    return {
      ok: false,
      code: "UNSUPPORTED_TYPE",
      message: "Only PDF, JPEG or PNG files are accepted.",
    };

  const declared = (f.declaredType ?? "").toLowerCase().split(";")[0].trim();
  if (declared && declared !== "application/octet-stream" && declared !== mime) {
    return {
      ok: false,
      code: "TYPE_MISMATCH",
      message: "The file's content does not match its declared type.",
    };
  }
  const safeName = sanitizeFilename(f.name);
  const dot = safeName.lastIndexOf(".");
  const ext = dot > 0 ? safeName.slice(dot + 1).toLowerCase() : "";
  if (ext && !EXT[mime].accepted.includes(ext)) {
    return {
      ok: false,
      code: "EXTENSION_MISMATCH",
      message: "The file extension does not match its content.",
    };
  }
  void (KYC_ALLOWED_TYPES satisfies readonly KycMime[]);
  return {
    ok: true,
    mime,
    ext: EXT[mime].ext,
    safeName,
    size,
    sha256: createHash("sha256").update(f.bytes).digest("hex"),
  };
}

/** Server-generated object key: customers/<customer uuid>/<random uuid>.<verified ext>. Nothing client-supplied is in it. */
export const buildStorageKey = (customerId: string, ext: "pdf" | "jpg" | "png") =>
  `customers/${customerId}/${randomUUID()}.${ext}`;
