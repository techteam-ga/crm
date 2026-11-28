"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Dialog } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { ProjectView } from "@/lib/plots";
import { ProjectFormDialog } from "./projects-view";

export function ProjectDetailActions({
  project,
  canEdit,
  canDelete,
}: {
  project: ProjectView;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function del() {
    setBusy(true);
    setError(null);
    try {
      await api(`/projects/${project.id}`, { method: "DELETE" });
      router.replace("/projects");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
      setBusy(false);
    }
  }
  if (!canEdit && !canDelete) return null;
  return (
    <>
      <div className="flex gap-2">
        {canEdit && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" /> Edit
          </Button>
        )}
        {canDelete && project.totalPlots === 0 && (
          <Button variant="outline" onClick={() => setDeleting(true)}>
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        )}
      </div>
      <ProjectFormDialog
        key={editing ? "e" : "c"}
        editing={editing ? project : null}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          router.refresh();
        }}
      />
      <Dialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete project "${project.name}"?`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={del}>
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
          Only a project with no plots can be deleted. This is recorded in the audit log.
        </p>
      </Dialog>
    </>
  );
}
