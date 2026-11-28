"use client";

import { Building2, Eye, Grid3x3, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PlotStatusBar, StatusCountChips } from "@/components/features/plots/status";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  Dialog,
  EmptyState,
  Field,
  FilterBar,
  Input,
  SearchInput,
  StatCard,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { ProjectView } from "@/lib/plots";
import { isValidProjectText, normalizeName, sanitizeProjectText } from "@/lib/validators";

const PROJECT_TEXT_MSG = "Use letters, numbers, spaces and & . , ' ( ) / - only.";
/** Client mirror of projectSchema (src/lib/schemas.ts). Empty location is allowed. */
function projectTextError(raw: string, required: boolean): string | null {
  const n = normalizeName(raw);
  if (!n) return required ? "Required" : null;
  if (n.length < 2) return "Enter at least 2 characters.";
  return isValidProjectText(n) ? null : PROJECT_TEXT_MSG;
}

type Props = { projects: ProjectView[]; canAdd: boolean; canEdit: boolean; canDelete: boolean };

/** Project List (P04 / FR-PLT-004): projects with plot counts; Add / Edit / Delete per permission, View for everyone. */
export function ProjectsView({ projects, canAdd, canEdit, canDelete }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState<ProjectView | "new" | null>(null);
  const [deleting, setDeleting] = useState<ProjectView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const shown = term
    ? projects.filter((p) => `${p.name} ${p.location ?? ""}`.toLowerCase().includes(term))
    : projects;
  const plotTotal = projects.reduce((n, p) => n + p.totalPlots, 0);
  const availableTotal = projects.reduce((n, p) => n + p.counts.available, 0);

  async function doDelete() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/projects/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Projects"
          value={projects.length}
          icon={<Building2 className="h-5 w-5" />}
        />
        <StatCard
          label="Total plots"
          value={plotTotal}
          icon={<Grid3x3 className="h-5 w-5" />}
          tone="gold"
        />
        <StatCard
          label="Available plots"
          value={availableTotal}
          caption={
            plotTotal
              ? `${Math.round((availableTotal / plotTotal) * 100)}% of inventory`
              : undefined
          }
          icon={<Grid3x3 className="h-5 w-5" />}
          tone="info"
        />
      </div>
      <FilterBar>
        <div className="min-w-[200px] flex-1">
          <SearchInput
            aria-label="Search projects"
            placeholder="Search projects by name or location"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {canAdd && (
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Add Project
          </Button>
        )}
      </FilterBar>
      <Card className="p-0">
        {shown.length === 0 && projects.length > 0 ? (
          <EmptyState
            title="No projects match your search"
            description="Try a different name or location."
          />
        ) : projects.length === 0 ? (
          <EmptyState
            title="No projects yet"
            description={
              canAdd
                ? "Add a project first — plots are added inside a project."
                : "Projects will appear here once they have been added."
            }
            action={
              canAdd ? (
                <Button variant="outline" onClick={() => setEditing("new")}>
                  <Plus className="h-4 w-4" /> Add Project
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Projects with plot counts</caption>
              <THead>
                <tr>
                  <Th>Project</Th>
                  <Th className="text-right">Plots</Th>
                  <Th className="hidden lg:table-cell">By status</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {shown.map((p) => (
                  <Tr key={p.id}>
                    <Td>
                      <Link
                        href={`/projects/${p.id}`}
                        className="text-primary font-medium [overflow-wrap:anywhere] hover:underline"
                      >
                        {p.name}
                      </Link>
                      <div className="text-muted text-[12px] [overflow-wrap:anywhere]">
                        {p.location ?? "No location"}
                      </div>
                    </Td>
                    <Td label="Plots" className="text-right font-medium">
                      {p.totalPlots}
                    </Td>
                    <Td label="By status" wide className="hidden lg:table-cell">
                      <PlotStatusBar counts={p.counts} className="mb-1.5 max-w-xs" />
                      <StatusCountChips counts={p.counts} />
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Link
                          href={`/projects/${p.id}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <Eye className="h-4 w-4" />{" "}
                          <span className="sr-only xl:not-sr-only">
                            View<span className="sr-only"> {p.name}</span>
                          </span>
                        </Link>
                        {canEdit && (
                          <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                            <Pencil className="h-4 w-4" />{" "}
                            <span className="sr-only xl:not-sr-only">
                              Edit<span className="sr-only"> {p.name}</span>
                            </span>
                          </Button>
                        )}
                        {canDelete && p.totalPlots === 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setError(null);
                              setDeleting(p);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />{" "}
                            <span className="sr-only xl:not-sr-only">
                              Delete<span className="sr-only"> {p.name}</span>
                            </span>
                          </Button>
                        )}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      <ProjectFormDialog
        key={editing === null ? "closed" : editing === "new" ? "new" : editing.id}
        editing={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          router.refresh();
        }}
      />
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete project "${deleting?.name ?? ""}"?`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={doDelete}>
              Delete
            </Button>
          </>
        }
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-muted">
          Only a project with no plots can be deleted. This cannot be undone.
        </p>
      </Dialog>
    </>
  );
}

export function ProjectFormDialog({
  editing,
  onClose,
  onSaved,
}: {
  editing: ProjectView | "new" | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const project = editing && editing !== "new" ? editing : null;
  const [v, setV] = useState({ name: project?.name ?? "", location: project?.location ?? "" });
  const [touched, setTouched] = useState({ name: false, location: false });
  const nameErr = projectTextError(v.name, true);
  const locErr = projectTextError(v.location, false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (nameErr || locErr || busy) {
      setTouched({ name: true, location: true });
      return;
    }
    setBusy(true);
    setError(null);
    setFields({});
    const body = { name: normalizeName(v.name), location: normalizeName(v.location) || null };
    try {
      if (project) await api(`/projects/${project.id}`, { method: "PATCH", body });
      else await api("/projects", { body });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={editing !== null}
      onClose={onClose}
      title={project ? "Edit project" : "Add project"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="project-form" loading={busy} disabled={!!nameErr || !!locErr}>
            Save
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="Project name"
          htmlFor="pf-name"
          error={fields.name?.[0] ?? (touched.name ? (nameErr ?? undefined) : undefined)}
        >
          <Input
            id="pf-name"
            required
            maxLength={120}
            value={v.name}
            placeholder="e.g. Emerald Meadows Phase 1"
            onChange={(e) => setV({ ...v, name: sanitizeProjectText(e.target.value, 120) })}
            onBlur={() => setTouched((t) => ({ ...t, name: true }))}
          />
        </Field>
        <Field
          label="Location"
          htmlFor="pf-loc"
          error={fields.location?.[0] ?? (touched.location ? (locErr ?? undefined) : undefined)}
        >
          <Input
            id="pf-loc"
            maxLength={200}
            value={v.location}
            placeholder="e.g. Whitefield, Bengaluru"
            onChange={(e) => setV({ ...v, location: sanitizeProjectText(e.target.value, 200) })}
            onBlur={() => setTouched((t) => ({ ...t, location: true }))}
          />
        </Field>
      </form>
    </Dialog>
  );
}
