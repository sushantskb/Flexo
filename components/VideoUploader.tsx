"use client";
import { useToast } from "@/components/Toast";
import { registerDraftCheckpoint } from "@/hooks/useServerDraft";
import { useUploadDraftScope, useUploadDraftReady } from "@/components/UploadDraftScope";
import React, { useEffect, useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { createVideoTransfer, getVideoStatus, type TransferState, type VideoTransfer } from "@/lib/videoTransfer";

interface VideoUploaderProps {
  onSuccess?: (id: string) => void; label?: string; slot?: string;
  onStateChange?: (state: TransferState) => void;
}
export default function VideoUploader({ onSuccess, label = "Choose a video to upload", slot, onStateChange }: VideoUploaderProps) {
  const toast = useToast();
  const lastStage = useRef("");
  const scope = useUploadDraftScope(), draftReady = useUploadDraftReady(), generatedSlot = useId();
  const slotId = slot || generatedSlot;
  const [state, setState] = useState<TransferState | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [paused, setPaused] = useState(false), [restored, setRestored] = useState(false);
  const transfer = useRef<VideoTransfer | null>(null), localFile = useRef<File | null>(null), input = useRef<HTMLInputElement>(null);
  const successCallback = useRef(onSuccess), stateCallback = useRef(onStateChange);
  successCallback.current = onSuccess; stateCallback.current = onStateChange;
  const current = useRef({ busy, failed, paused, state }); current.current = { busy, failed, paused, state };
  useEffect(() => { if (state) stateCallback.current?.(state); }, [state]);
  useEffect(() => registerDraftCheckpoint(scope, async () => {
    const value = current.current;
    if (value.busy || value.failed || value.paused || value.state?.state === "failed") throw new Error("Finish or resume the video upload before publishing.");
  }), [scope]);
  const update = (next: TransferState) => { if (next.state !== lastStage.current) { lastStage.current = next.state; if(next.state === "ready") toast.success("Video processing complete."); else if(next.state === "failed") toast.error(next.message); } setState(next); if (next.state === "failed") setFailed(true); };
  const start = (file?: File, videoId?: string) => {
    setBusy(!!file); setFailed(false); setPaused(false);
    transfer.current = createVideoTransfer({ file, videoId, scope, slot: slotId, onUpdate: update,
      onSuccess: id => {
        setBusy(false); localFile.current = null; toast.success("Upload saved. You can close this tab while processing continues.");
        setState({ videoId: id, state: "queued", progress: 0, safeToClose: true, message: "Upload saved. Queued for video processing…" });
        successCallback.current?.(id);
      },
      onError: message => { toast.error(message); setBusy(false); setFailed(true); setState(previous => ({ ...previous, state: "failed", progress: previous?.progress || 0, message, safeToClose: false })); },
    });
    transfer.current.start();
  };
  useEffect(() => {
    if (!draftReady) return;
    let cancelled = false;
    void getVideoStatus({ scope, slot: slotId }).then(saved => {
      if (cancelled || !saved) return;
      setState(saved);
      if (saved.safeToClose && saved.videoId) start(undefined, saved.videoId);
      else setFailed(true);
    }).catch(() => {}).finally(() => { if (!cancelled) setRestored(true); });
    return () => { cancelled = true; void transfer.current?.abort(); };
  }, [scope, slotId, draftReady]);
  const indeterminate = !!state && ["queued", "processing", "initializing"].includes(state.state) || state?.state === "encoding" && !state.progress;
  const resume = async () => {
    if (!localFile.current) { input.current?.click(); return; }
    await transfer.current?.abort(); start(localFile.current);
  };
  return <div className="w-full">
    <label className="flex min-h-32 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 glass-inset p-4 text-[#a1a1a6] hover:border-white/40">
      <Upload size={20} className="mb-3" />
      <p role={failed ? "alert" : "status"} className="px-3 text-center text-sm">{state?.message || label}</p>
      {state?.name && <p className="mt-2 max-w-full truncate text-xs">{state.name}</p>}
      <input ref={input} type="file" accept="video/*,.mkv" aria-label={label} disabled={busy || !restored} className="sr-only" onChange={async event => {
        const file = event.target.files?.[0]; event.target.value = "";
        if (!file || busy) return;
        await transfer.current?.abort(); localFile.current = file; start(file);
      }} />
    </label>
    {state && <div className="mt-3">
      <div className="mb-2 flex justify-between gap-3 text-xs text-neutral-300">
        <span>{paused ? "Paused — reselect the original file after reopening to resume." : state.safeToClose ? "Safe to close — upload saved; processing continues on the video server." : "Keep this tab open until the upload is saved."}</span>
        <span>{indeterminate ? "In progress" : `${Math.round(state.progress)}%`}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Video upload progress" aria-valuemin={0} aria-valuemax={100} {...(!indeterminate ? { "aria-valuenow": state.progress } : {})}>
        <div className={`h-full rounded-full bg-gradient-to-r from-pink-500 to-purple-500 ${indeterminate ? "upload-progress-indeterminate" : "transition-[width]"}`} style={{ width: indeterminate ? "30%" : `${state.progress}%` }} />
      </div>
    </div>}
    {busy && <button type="button" className="admin-secondary-action mt-3 px-4 py-2 text-sm" onClick={() => {
      setPaused(true); setBusy(false); void transfer.current?.abort();
      setState(previous => previous ? { ...previous, state: "paused", message: "Upload paused. Resume to continue from the saved position." } : previous);
    }}>Pause upload</button>}
    {(paused || failed) && <button type="button" className="admin-secondary-action mt-3 px-4 py-2 text-sm" onClick={() => { void resume(); }}>Resume upload</button>}
  </div>;
}
