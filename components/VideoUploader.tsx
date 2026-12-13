"use client";
import { registerDraftCheckpoint } from "@/hooks/useServerDraft";
import { useUploadDraftScope } from "@/components/UploadDraftScope";
import React, { useEffect, useRef, useState } from "react";
import * as tus from "tus-js-client";
import { Upload } from "lucide-react";
import { authorizeBunnyUpload, bunnyUploadOptions, bunnyUploadError, saveUploadSession } from "@/lib/bunnyUpload";

interface VideoUploaderProps {
  onSuccess?: (id: string) => void;
}

export default function VideoUploader({ onSuccess }: VideoUploaderProps) {
  const draftScope = useUploadDraftScope();
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const uploadRef = useRef<tus.Upload | null>(null);
  useEffect(() => registerDraftCheckpoint(draftScope, async () => {
    if (busy) throw new Error("Wait for the current video upload to finish before publishing.");
  }), [draftScope, busy]);
  useEffect(() => () => { void uploadRef.current?.abort().catch(() => {}); }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || busy) return;
    void uploadRef.current?.abort().catch(() => {});
    uploadRef.current = null;
    setBusy(true);
    setFailed(false);

    setStatus("Authorizing...");
    setProgress(0);
    e.target.value = "";
    try {
      const credentials = await authorizeBunnyUpload(file, draftScope);
      const { videoId } = credentials;
      setProgress(Math.floor((credentials.uploadedBytes || 0) / file.size * 100));
      if (credentials.completed) { setBusy(false); setStatus("Video uploaded"); setProgress(100); onSuccess?.(videoId); return; }

      const upload = new tus.Upload(file, {
      ...bunnyUploadOptions(file, credentials, setStatus),
      onProgress: (bytesUploaded, bytesTotal) => {
        setProgress(Number(((bytesUploaded / bytesTotal) * 100).toFixed(2)));
        setStatus("Uploading...");
      },
      onSuccess: async () => {
        try { await saveUploadSession(videoId, { completed: true }); } catch (error) { setBusy(false); setFailed(true); setStatus(error instanceof Error ? error.message : "Could not save upload checkpoint."); return; }
        setBusy(false);
        setFailed(false);
        setStatus("Video uploaded");
        if (onSuccess) onSuccess(videoId);
      },
      onError: (error) => {
        setBusy(false);
        setFailed(true);
        setStatus(bunnyUploadError(error));
      },
      });
      uploadRef.current = upload;
      upload.start();
    } catch (error) {
      setBusy(false);
      setFailed(true);
      setStatus(error instanceof Error ? error.message : "Could not initialize video upload.");
    }
  };

  return (
    <div className="w-full">
      <label className="flex h-32 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 glass-inset text-[#a1a1a6] transition-colors hover:border-white/40 hover:bg-white/15">
        <Upload size={20} strokeWidth={1.5} className="mb-3" />
        <p role={failed ? "alert" : "status"} className="px-3 text-center text-sm">{status || "Choose a video to upload"}</p>
        <input type="file" accept="video/*,.mkv" disabled={busy} onChange={handleFileUpload} className="hidden" />
      </label>
      {failed && uploadRef.current && <button type="button" onClick={() => { setBusy(true); setFailed(false); setStatus("Resuming…"); uploadRef.current?.start(); }} className="mt-3 rounded-lg border border-white/20 px-4 py-2 text-sm text-white hover:bg-white/10">Resume upload</button>}
      {progress > 0 && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-[#d571a8] transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
}
