"use client";
import { registerDraftCheckpoint } from "@/hooks/useServerDraft";
import {
  useUploadDraftScope,
  useUploadDraftReady,
} from "@/components/UploadDraftScope";
import React, { useEffect, useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import {
  createVideoTransfer,
  describeTransfer,
  getStagedUpload,
  stagingRequest,
  type TransferState,
  type VideoTransfer,
} from "@/lib/videoTransfer";

interface VideoUploaderProps {
  onSuccess?: (id: string) => void;
  label?: string;
  slot?: string;
  onStateChange?: (state: TransferState) => void;
}
export default function VideoUploader({
  onSuccess,
  label = "Choose a video to upload",
  slot,
  onStateChange,
}: VideoUploaderProps) {
  const stateCallback = useRef(onStateChange);
  stateCallback.current = onStateChange;
  const scope = useUploadDraftScope();
  const draftReady = useUploadDraftReady();
  const generatedSlot = useId();
  const slotId = slot || generatedSlot;
  const [state, setState] = useState<TransferState | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<"direct" | "background">("direct");
  const switchingJob = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const localFile = useRef<File | null>(null);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (state) stateCallback.current?.(state);
  }, [state]);
  const transfer = useRef<VideoTransfer | null>(null);
  const callback = useRef(onSuccess);
  callback.current = onSuccess;
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const succeed = (id: string) => {
    setBusy(false);
    setFailed(false);
    setPaused(false);
    localFile.current = null;
    setState((previous) => ({
      ...previous,
      state: "ready",
      progress: 100,
      message: "Video uploaded to the video server",
      safeToClose: true,
      videoId: id,
    }));
    callback.current?.(id);
  };
  const fail = (message: string) => {
    setBusy(false);
    setFailed(true);
    setState((previous) => ({
      ...previous,
      state: "failed",
      progress: previous?.progress || 0,
      message,
      safeToClose: previous?.safeToClose || false,
    }));
  };
  useEffect(
    () =>
      registerDraftCheckpoint(scope, async () => {
        if (busyRef.current || failed || paused)
          throw new Error(
            "Finish or resume the video upload before publishing.",
          );
      }),
    [scope, failed, paused],
  );
  useEffect(() => {
    if (!draftReady) return;
    let cancelled = false;
    void getStagedUpload({ scope, slot: slotId })
      .then((job) => {
        if (cancelled || !job) return;
        setMethod("background");
        setState(describeTransfer(job));
        if (job.state === "ready" && job.videoId) succeed(job.videoId);
        else if (
          [
            "stored",
            "submitting",
            "transferring",
            "queued",
            "encoding",
          ].includes(job.state)
        ) {
          setBusy(true);
          transfer.current = createVideoTransfer({
            scope,
            slot: slotId,
            jobId: job.id,
            onUpdate: setState,
            onSuccess: succeed,
            onError: fail,
          });
          transfer.current.start();
        } else {
          setFailed(true);
          setState({
            ...describeTransfer(job),
            message:
              job.error ||
              "Select the original file to resume the saved upload.",
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRestored(true);
      });
    return () => {
      cancelled = true;
      void transfer.current?.abort();
    };
  }, [scope, slotId, draftReady]);
  const handleFileUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || (busy && !switchingJob.current)) return;
    const switching = !!switchingJob.current;
    await transfer.current?.abort();
    if (switchingJob.current) {
      setBusy(true);
      try {
        await stagingRequest("switch-direct", {
          id: switchingJob.current,
          file: {
            name: file.name,
            size: file.size,
            lastModified: file.lastModified,
          },
        });
        switchingJob.current = null;
        setMethod("direct");
      } catch (error) {
        switchingJob.current = null;
        fail(
          error instanceof Error
            ? error.message
            : "Could not switch upload method.",
        );
        return;
      }
    }
    localFile.current = file;
    setBusy(true);
    setFailed(false);
    setPaused(false);
    setState({
      state: "initializing",
      progress: 0,
      message: "Preparing upload…",
      safeToClose: false,
    });
    transfer.current = createVideoTransfer({
      file,
      method: switching ? "direct" : method,
      scope,
      slot: slotId,
      onUpdate: setState,
      onSuccess: succeed,
      onError: fail,
    });
    transfer.current.start();
  };
  const indeterminate =
    [
      "stored",
      "submitting",
      "transferring",
      "queued",
      "initializing",
      "waiting",
    ].includes(state?.state || "") ||
    (state?.state === "encoding" && !state.progress);
  return (
    <div className="w-full">
      <fieldset
        disabled={busy || (!!state?.id && state.state !== "ready")}
        className="mb-4 grid gap-2 sm:grid-cols-2"
        aria-label="Upload method"
      >
        <label
          className={`cursor-pointer rounded-xl border p-3 text-sm ${method === "direct" ? "border-pink-400/60 bg-pink-500/10" : "border-white/10"}`}
        >
          <input
            type="radio"
            name={`upload-method-${slotId}`}
            value="direct"
            checked={method === "direct"}
            onChange={() => setMethod("direct")}
            className="mr-2"
          />
          Direct upload · Recommended
          <span className="mt-1 block text-xs text-neutral-400">
            Uploads straight to the video server. Keep this tab open.
          </span>
        </label>
        <label
          className={`cursor-pointer rounded-xl border p-3 text-sm ${method === "background" ? "border-pink-400/60 bg-pink-500/10" : "border-white/10"}`}
        >
          <input
            type="radio"
            name={`upload-method-${slotId}`}
            value="background"
            checked={method === "background"}
            onChange={() => setMethod("background")}
            className="mr-2"
          />
          Background transfer · Experimental
          <span className="mt-1 block text-xs text-neutral-400">
            Uses temporary storage first. Can take longer; safe to close after
            handoff.
          </span>
        </label>
      </fieldset>
      {state?.id && state.state !== "ready" && (
        <button
          type="button"
          className="admin-secondary-action mb-3 px-4 py-2 text-sm"
          onClick={() => {
            switchingJob.current = state.id!;
            inputRef.current?.click();
          }}
        >
          Switch to direct upload — select original file
        </button>
      )}
      <label className="flex min-h-32 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 glass-inset p-4 text-[#a1a1a6] transition-colors hover:border-white/40 hover:bg-white/15">
        <Upload size={20} strokeWidth={1.5} className="mb-3" />
        <p
          role={failed ? "alert" : "status"}
          className="px-3 text-center text-sm"
        >
          {state?.message || label}
        </p>
        {state?.name && (
          <p className="mt-2 max-w-full truncate text-xs">{state.name}</p>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="video/*,.mkv"
          aria-label={label}
          disabled={(busy && !state?.id) || !restored}
          onChange={handleFileUpload}
          className="sr-only"
        />
      </label>
      {state && (
        <div className="mt-3">
          <div className="mb-2 flex justify-between gap-3 text-xs text-neutral-300">
            <span>
              {paused
                ? "Paused — completed parts are saved. Reselect the original file after reopening this tab."
                : state.safeToClose
                  ? "Safe to close — the server keeps working."
                  : state.state === "ready"
                    ? "Complete"
                    : "Keep this tab open until the server handoff finishes."}
            </span>
            <span>
              {indeterminate ? "In progress" : `${Math.round(state.progress)}%`}
            </span>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-label="Video upload progress"
            {...(!indeterminate ? { "aria-valuenow": state.progress } : {})}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`h-full rounded-full bg-gradient-to-r from-pink-500 to-purple-500 ${indeterminate ? "upload-progress-indeterminate" : "transition-[width]"}`}
              style={{ width: indeterminate ? "30%" : `${state.progress}%` }}
            />
          </div>
        </div>
      )}
      {busy &&
        ["uploading_temp", "uploading_main"].includes(state?.state || "") && (
          <button
            type="button"
            className="admin-secondary-action mt-3 px-4 py-2 text-sm"
            onClick={() => {
              setPaused(true);
              setBusy(false);
              setState((previous) =>
                previous
                  ? {
                      ...previous,
                      state: "paused",
                      message:
                        "Upload paused. Completed parts are saved; resume when ready.",
                      safeToClose: false,
                    }
                  : previous,
              );
              void transfer.current?.abort();
            }}
          >
            Pause upload
          </button>
        )}
      {paused && (
        <button
          type="button"
          className="admin-secondary-action mt-3 px-4 py-2 text-sm"
          onClick={() => {
            if (!localFile.current) {
              inputRef.current?.click();
              return;
            }
            setPaused(false);
            setBusy(true);
            setFailed(false);
            transfer.current = createVideoTransfer({
              file: localFile.current,
              method,
              scope,
              slot: slotId,
              jobId: state?.id,
              onUpdate: setState,
              onSuccess: succeed,
              onError: fail,
            });
            transfer.current.start();
          }}
        >
          Resume upload
        </button>
      )}
      {(failed || paused) && state?.id && (
        <button
          type="button"
          className="admin-secondary-action mt-3 mr-3 px-4 py-2 text-sm"
          onClick={() => {
            void stagingRequest("cancel", { id: state.id })
              .then(() => {
                setState(null);
                setPaused(false);
                localFile.current = null;
                setFailed(false);
                setBusy(false);
              })
              .catch((error) => fail(error.message));
          }}
        >
          Discard incomplete upload
        </button>
      )}
      {failed && !paused && (
        <button
          type="button"
          className="admin-secondary-action mt-3 px-4 py-2 text-sm"
          onClick={() => {
            if (state?.id && state.safeToClose) {
              setBusy(true);
              setFailed(false);
              transfer.current = createVideoTransfer({
                scope,
                slot: slotId,
                jobId: state.id,
                onUpdate: setState,
                onSuccess: succeed,
                onError: fail,
              });
              transfer.current.start();
            } else if (localFile.current) {
              setBusy(true);
              setFailed(false);
              transfer.current = createVideoTransfer({
                file: localFile.current,
                method,
                scope,
                slot: slotId,
                jobId: state?.id,
                onUpdate: setState,
                onSuccess: succeed,
                onError: fail,
              });
              transfer.current.start();
            } else inputRef.current?.click();
          }}
        >
          Resume upload
        </button>
      )}
    </div>
  );
}
