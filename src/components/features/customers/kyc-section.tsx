"use client";

import { ExternalLink, FileText, Lock, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  CardHeader,
  Dialog,
  EmptyState,
  Field,
  Select,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { api, apiUpload, ApiError } from "@/lib/api-client";
import {
  fmtBytes,
  KYC_ACCEPT_ATTR,
  KYC_ALLOWED_LABEL,
  KYC_MAX_BYTES,
  SIGNED_URL_TTL_SECONDS,
  type DocumentView,
  type FormOption,
} from "@/lib/customers";

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

/**
 * KYC section of the Customer Profile (FR-CRM-001, 004; P09 "Upload KYC (Add)", "Download"). Files go to a PRIVATE bucket; this
 * component never sees a storage key — "View" asks the server for a link that expires in about a minute. Documents are
 * append-only: the SRS defines no replace, remove or verification flow, so none is offered. Client checks below are hints; the
 * server re-validates content, size and name.
 */
export function KycSection({
  customerId,
  documents,
  documentTypes,
  canUpload,
}: {
  customerId: string;
  documents: DocumentView[];
  documentTypes: FormOption[];
  canUpload: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [typeId, setTypeId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [ok, setOk] = useState(false);
  const [link, setLink] = useState<{ url: string; filename: string; seconds: number } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const configured = documentTypes.length > 0;

  function pick(f: File | null) {
    setOk(false);
    setError(null);
    setFields({});
    if (f && f.size > KYC_MAX_BYTES) {
      setError("The file is larger than 5 MB.");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setFile(f);
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file || !typeId) return;
    setBusy(true);
    setError(null);
    setFields({});
    setOk(false);
    const form = new FormData();
    form.set("documentTypeId", typeId);
    form.set("file", file);
    try {
      await apiUpload(`/customers/${customerId}/documents`, form);
      setOk(true);
      setFile(null);
      setTypeId("");
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function open(d: DocumentView) {
    setOpening(d.id);
    setLinkError(null);
    try {
      const r = await api<{ url: string; expiresInSeconds: number; filename: string }>(
        `/customers/${customerId}/documents/${d.id}/access`,
      );
      setLink({ url: r.url, filename: r.filename, seconds: r.expiresInSeconds });
    } catch (err) {
      setLinkError(err instanceof ApiError ? err.message : "Could not open the document.");
    } finally {
      setOpening(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title={`KYC documents · ${documents.length}`}
        description={`Private storage · links expire in about ${SIGNED_URL_TTL_SECONDS} seconds · every access is audited`}
        action={<Lock className="text-primary mt-0.5 h-4 w-4" aria-hidden />}
      />

      {!configured && (
        <Alert tone="warning" className="mb-4">
          <strong>Document types are not configured yet.</strong> Uploads are disabled until an
          administrator adds the document types —{" "}
          <Link href="/masters" className="font-medium underline">
            add in Masters
          </Link>
          .
        </Alert>
      )}
      {linkError && (
        <Alert tone="error" className="mb-4">
          {linkError}
        </Alert>
      )}

      {canUpload && (
        <form
          onSubmit={upload}
          className="border-primary/30 bg-primary-soft/40 mb-5 grid gap-3 rounded-lg border border-dashed p-4 md:grid-cols-[1fr_1fr_auto] md:items-start"
          noValidate
        >
          <Field label="Document type" htmlFor="kyc-type" error={fields.documentTypeId?.[0]}>
            <Select
              id="kyc-type"
              disabled={!configured || busy}
              value={typeId}
              onChange={(e) => setTypeId(e.target.value)}
            >
              <option value="">
                {configured ? "Select a type…" : "No document types configured"}
              </option>
              {documentTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="File" htmlFor="kyc-file" hint={KYC_ALLOWED_LABEL} error={fields.file?.[0]}>
            <input
              ref={fileRef}
              id="kyc-file"
              type="file"
              accept={KYC_ACCEPT_ATTR}
              disabled={!configured || busy}
              aria-describedby="kyc-file-msg"
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
              className="border-line bg-card file:bg-table-head block w-full rounded-lg border text-[14px] file:mr-3 file:border-0 file:px-3 file:py-2.5 file:font-semibold"
            />
          </Field>
          <div className="md:pt-[26px]">
            <Button type="submit" loading={busy} disabled={!configured || !file || !typeId}>
              <Upload className="h-4 w-4" /> Upload
            </Button>
          </div>
          <div id="kyc-file-msg" className="space-y-2 md:col-span-3" aria-live="polite">
            {file && !busy && (
              <p className="text-muted text-[13px]">
                Selected: {file.name} ({fmtBytes(file.size)})
              </p>
            )}
            {busy && (
              <p className="text-muted text-[13px]">Uploading — please keep this page open…</p>
            )}
            {error && <Alert tone="error">{error}</Alert>}
            {ok && <Alert tone="success">Document uploaded.</Alert>}
          </div>
        </form>
      )}

      {documents.length === 0 ? (
        <EmptyState
          title="No documents uploaded"
          description={
            configured
              ? "Uploaded KYC documents will be listed here."
              : "Document types must be configured before documents can be uploaded."
          }
        />
      ) : (
        <TableContainer>
          <Table cards>
            <caption className="sr-only">KYC documents</caption>
            <THead>
              <tr>
                <Th>Document</Th>
                <Th className="hidden md:table-cell">Type</Th>
                <Th>Uploaded</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {documents.map((d) => (
                <Tr key={d.id}>
                  <Td>
                    <div className="flex items-start gap-2">
                      <FileText className="text-muted mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <div>
                        <div className="font-medium [overflow-wrap:anywhere]">{d.filename}</div>
                        <div className="text-muted text-[12px]">
                          {fmtBytes(d.sizeBytes)} · {d.contentType.split("/")[1].toUpperCase()}
                        </div>
                      </div>
                    </div>
                  </Td>
                  <Td label="Type" className="hidden md:table-cell">
                    <Badge tone="neutral">{d.documentTypeLabel}</Badge>
                  </Td>
                  <Td label="Uploaded">{fmtDate(d.uploadedAt)}</Td>
                  <Td>
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        loading={opening === d.id}
                        onClick={() => open(d)}
                      >
                        <ExternalLink className="h-4 w-4" />{" "}
                        <span className="sr-only md:not-sr-only">
                          View<span className="sr-only"> {d.filename}</span>
                        </span>
                      </Button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TableContainer>
      )}

      <Dialog
        open={!!link}
        onClose={() => setLink(null)}
        title="Document ready"
        footer={
          <Button variant="outline" onClick={() => setLink(null)}>
            Close
          </Button>
        }
      >
        {link && (
          <div className="space-y-3">
            <p className="[overflow-wrap:anywhere]">{link.filename}</p>
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants()}
            >
              <ExternalLink className="h-4 w-4" /> Open document
            </a>
            <p className="text-muted text-[13px]">
              This secure link expires in about {link.seconds} seconds. Opening a document is
              recorded in the audit log.
            </p>
          </div>
        )}
      </Dialog>
    </Card>
  );
}
