import { useConfirm } from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { useUploadDraftScope } from "@/components/UploadDraftScope";
import { stopDraftScope } from "@/hooks/useServerDraft";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import { Plus, FolderOpen, ExternalLink } from "lucide-react";
export default function DraftWorkspaceActions({
  kind,
  ready,
}: {
  kind: "movie" | "series";
  ready: boolean;
}) {
  const confirmAction = useConfirm();
  const toast = useToast();
  const router = useRouter();
  const scope = useUploadDraftScope();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [id, setId] = useState("");
  useEffect(() => setId(crypto.randomUUID()), []);
  const [open, setOpen] = useState(false);
  const { data, error } = useSWR(
    open ? `/api/admin/draft-list?kind=${kind}` : null,
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Could not load drafts.");
      return response.json();
    },
    { refreshInterval: 15000 },
  );
  const path = `/admin/add-${kind === "movie" ? "movies" : "series"}`;
  return (
    <div className="create-draft-actions">
      <a
        href={id ? `${path}?draft=${id}` : undefined}
        target="_blank"
        rel="noopener noreferrer"
        className="admin-secondary-action inline-flex items-center gap-2 px-4 py-2 text-sm"
        aria-disabled={!ready || !id}
        onClick={(event) => {
          if (!ready || !id) {
            event.preventDefault();
            return;
          }
          setId(crypto.randomUUID());
        }}
      >
        <Plus size={15} /> Start new <ExternalLink size={12} />
      </a>
      <button
        type="button"
        className="admin-secondary-action inline-flex items-center gap-2 px-4 py-2 text-sm"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <FolderOpen size={15} /> Saved drafts
      </button>
      <button type="button" disabled={!ready || cancelling} className="admin-danger-action px-4 py-2 text-sm" onClick={async () => {
        if (!await confirmAction("Discard this draft and delete its uploaded videos and tracked images from cloud storage? This cannot be undone.")) return;
        setCancelling(true); setCancelError("");
        try {
          await stopDraftScope(scope);
          const saved = await fetch(`/api/admin/drafts?scope=${encodeURIComponent(scope)}`).then(response => { if (!response.ok) throw new Error("Could not load draft."); return response.json(); });
          const response = await fetch(`/api/admin/drafts?scope=${encodeURIComponent(scope)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: saved.revision, generation: saved.generation, discardWorkspace: true }) });
          if (!response.ok) { const error = await response.json(); throw new Error(error.message || "Could not discard the draft. Reload and try again."); }
          toast.success("Draft discarded.");
          window.location.assign(kind === "movie" ? "/admin/movies" : "/admin/manage-series");
        } catch (error) { setCancelError((error as Error).message); toast.error((error as Error).message); setCancelling(false); }
      }}>{cancelling ? "Discarding…" : "Cancel & discard draft"}</button>
      {cancelError && <p role="alert">{cancelError} Reload before continuing to edit.</p>}
      {open && (
        <div className="create-draft-list glass-surface">
          <p className="mb-3 text-sm text-neutral-300">
            Each draft opens in its own tab. Uploads and edits stay separate.
          </p>
          {error ? (
            <p role="alert">
              Could not load drafts. Close and reopen this list to retry.
            </p>
          ) : !data ? (
            <p>Loading drafts…</p>
          ) : data.length === 0 ? (
            <p>No saved drafts yet.</p>
          ) : (
            data.map((draft: any) => (
              <a
                key={draft.scope}
                href={draft.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 border-t border-white/10 py-3 text-sm"
              >
                <span>{draft.title}</span>
                <span className="text-xs text-neutral-400">
                  {draft.href === router.asPath
                    ? "Current draft"
                    : "Open draft"}{" "}
                  <ExternalLink size={12} className="inline" />
                </span>
              </a>
            ))
          )}
        </div>
      )}
    </div>
  );
}
