"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button, Card, EmptyState, Field, Input } from "@/components/ui";
import type { TreeNode } from "@/lib/associates";
import { AssociateStatusBadge, RankBadge } from "./associate-status";

/** Keeps a node when it or any descendant matches (name or Associate Code). */
function filterTree(n: TreeNode, q: string): TreeNode | null {
  const kids = n.children.map((c) => filterTree(c, q)).filter((c): c is TreeNode => c !== null);
  const hit = n.fullName.toLowerCase().includes(q) || n.associateCode.toLowerCase().includes(q);
  return hit || kids.length ? { ...n, children: hit ? n.children : kids } : null;
}

function Node({
  node,
  depth,
  open,
  toggle,
  force,
}: {
  node: TreeNode;
  depth: number;
  open: Set<string>;
  toggle: (id: string) => void;
  force: boolean;
}) {
  const expanded = force || open.has(node.id);
  const has = node.children.length > 0;
  return (
    <li
      role="treeitem"
      aria-selected={false}
      aria-expanded={has ? expanded : undefined}
      data-testid="tree-node"
    >
      <div
        className="border-line hover:bg-page flex items-center gap-2 border-b px-2 py-2"
        style={{ paddingLeft: 8 + Math.min(depth, 8) * 16 }}
      >
        {has ? (
          <button
            type="button"
            aria-label={`${expanded ? "Collapse" : "Expand"} ${node.fullName}`}
            onClick={() => toggle(node.id)}
            className="text-muted hover:text-ink h-6 w-6 shrink-0"
          >
            {expanded ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
          </button>
        ) : (
          <span className="h-6 w-6 shrink-0" aria-hidden />
        )}
        <Link
          href={`/associates/${node.id}`}
          className="text-primary min-w-0 flex-1 font-medium [overflow-wrap:anywhere] hover:underline"
        >
          {node.fullName}
        </Link>
        <span className="text-muted hidden font-mono text-[12px] sm:inline">
          {node.associateCode}
        </span>
        <RankBadge rank={node.rank} />
        {node.status === "inactive" && <AssociateStatusBadge status="inactive" />}
        {has && (
          <span
            className="bg-page text-muted shrink-0 rounded-full px-2 py-0.5 text-[12px] whitespace-nowrap"
            title={`${node.children.length} direct downline`}
            data-testid="tree-direct-count"
          >
            {node.children.length} direct
          </span>
        )}
      </div>
      {has && expanded && (
        <ul role="group">
          {node.children.map((c) => (
            <Node key={c.id} node={c} depth={depth + 1} open={open} toggle={toggle} force={force} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Team Tree (P23, FR-ASC-006): upline → downline by sponsor; Expand / Collapse all and Search. Shows only what the viewer may see. */
export function TeamTree({ roots, total }: { roots: TreeNode[]; total: number }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set(roots.map((r) => r.id)));
  const term = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      term ? roots.map((r) => filterTree(r, term)).filter((r): r is TreeNode => r !== null) : roots,
    [roots, term],
  );
  const allIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (n: TreeNode) => {
      if (n.children.length) ids.push(n.id);
      n.children.forEach(walk);
    };
    roots.forEach(walk);
    return ids;
  }, [roots]);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-2 sm:gap-3">
        <div className="w-full sm:w-72">
          <Field label="Search the tree" htmlFor="tt-q">
            <Input
              id="tt-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={60}
              placeholder="Name or Associate Code"
            />
          </Field>
        </div>
        <Button variant="outline" onClick={() => setOpen(new Set(allIds))}>
          Expand all
        </Button>
        <Button variant="outline" onClick={() => setOpen(new Set())}>
          Collapse all
        </Button>
        <span className="text-muted ml-auto text-[13px]" data-testid="tree-total">
          {total} associate{total === 1 ? "" : "s"}
        </span>
      </Card>
      <Card className="p-2">
        {shown.length === 0 ? (
          <EmptyState
            title={term ? "No one matches this search" : "No team to show"}
            description={
              term
                ? "Try a different name or code."
                : "Associates you are allowed to see will appear here."
            }
          />
        ) : (
          <ul role="tree" aria-label="Team tree">
            {shown.map((r) => (
              <Node key={r.id} node={r} depth={0} open={open} toggle={toggle} force={!!term} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
