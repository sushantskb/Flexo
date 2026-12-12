"use client";
import React, { useState } from "react";
import * as tus from "tus-js-client";
import { Upload } from "lucide-react";

interface VideoUploaderProps {
  onSuccess?: (id: string) => void;
}

export default function VideoUploader({ onSuccess }: VideoUploaderProps) {
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setStatus("Authorizing...");
    setProgress(0);
    e.target.value = "";
    try {
      const response = await fetch("/api/admin/create-upload", {
        method: "POST",
        body: JSON.stringify({ title: file.name }),
        headers: { "Content-Type": "application/json" },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not authorize video upload.");
      const { videoId, libraryId, expires, signature } = result;
      if (!videoId || !libraryId || !expires || !signature) throw new Error("The video service returned incomplete upload details.");

      const upload = new tus.Upload(file, {
      endpoint: "https://video.bunnycdn.com/tusupload",
      retryDelays: [0, 3000, 5000, 10000],
      headers: {
        AuthorizationSignature: signature,
        AuthorizationExpire: expires,
        VideoId: videoId,
        LibraryId: libraryId,
      },
      onProgress: (bytesUploaded, bytesTotal) => {
        setProgress(Number(((bytesUploaded / bytesTotal) * 100).toFixed(2)));
        setStatus("Uploading...");
      },
      onSuccess: () => {
        setStatus("Video uploaded");
        if (onSuccess) onSuccess(videoId);
      },
      onError: (error) => {
        console.error(error);
        setStatus(`Upload failed: ${error.message}`);
      },
      });
      upload.start();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not initialize video upload.");
    }
  };

  return (
    <div className="w-full">
      <label className="flex h-32 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 glass-inset text-[#a1a1a6] transition-colors hover:border-white/40 hover:bg-white/15">
        <Upload size={20} strokeWidth={1.5} className="mb-3" />
        <p className="px-3 text-center text-sm">{status || "Choose a video to upload"}</p>
        <input type="file" accept="video/*" onChange={handleFileUpload} className="hidden" />
      </label>
      {progress > 0 && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-[#d571a8] transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
}
