"use client";
import { useServerDraft } from "@/hooks/useServerDraft";
import DraftStatus from "@/components/DraftStatus";
import { useUploadDraftScope } from "@/components/UploadDraftScope";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import {
  createVideoTransfer,
  stagingRequest,
  type VideoTransfer,
} from "@/lib/videoTransfer";

import {
  Upload,
  X,
  CheckCircle2,
  XCircle,
  Loader2,
  Info,
  FileVideo,
  Save,
  ArrowRight,
  RefreshCw,
  FolderOpen,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────
type UploadStatus =
  "idle" | "authorizing" | "uploading" | "done" | "error" | "paused";

interface BulkFileState {
  id: string; // local UUID for tracking
  file: File | null;
  size: number;
  lastModified: number;
  type: string;
  name: string;
  normalizedIdentifier: string | null;
  progress: number;
  status: UploadStatus;
  videoId: string;
  errorMsg?: string;
  uploadInstance?: VideoTransfer;
  jobId?: string;
  transferStage?: string;
  transferState?: string;
  safeToClose?: boolean;
}

interface ParsedLine {
  raw: string;
  identifier: string | null;
  normalizedIdentifier: string | null;
  title: string;
  duration: string;
  episodeNumber: number | null;
}

interface BulkUploadTabProps {
  existingSeasons: { id?: string; number: number; episodeCount?: number }[];
  userEmail: string;
  onSave: (params: {
    isNewSeason: boolean;
    seasonId?: string;
    seasonNumber?: number;
    episodes: { title: string; videoId: string; duration: string }[];
  }) => Promise<void>;
}

// Helper to extract and normalize E<number> identifier (e.g. E01 -> E1)
function getNormalizedIdentifier(str: string): string | null {
  const ob = "[";
  const cb = "]";
  const regex = new RegExp(ob + "eE" + cb + "(\\d+)");
  const match = str.match(regex);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return `E${num}`;
}

// Parses a line of text: E01 Ryomen Sukuna 24m
function parseMetadataLine(line: string): ParsedLine {
  const trimmed = line.trim();
  const ob = "[";
  const cb = "]";

  // 1. Extract identifier (e.g. E01, e1, etc.)
  const idRegex = new RegExp(ob + "eE" + cb + "(\\d+)");
  const idMatch = trimmed.match(idRegex);
  const identifier = idMatch ? idMatch[0] : null;
  const episodeNumber = idMatch ? parseInt(idMatch[1], 10) : null;
  const normalizedIdentifier = idMatch ? `E${episodeNumber}` : null;

  // 2. Extract duration from end
  const durationRegex = new RegExp(
    "(\\d+\\s*" +
      ob +
      "mhMH" +
      cb +
      "(?:\\s*\\d+\\s*" +
      ob +
      "mhMH" +
      cb +
      ")?)$",
  );
  const durationMatch = trimmed.match(durationRegex);
  const duration = durationMatch ? durationMatch[1].trim() : "";

  // 3. Extract title (remove identifier and duration)
  let title = trimmed;
  if (identifier) {
    title = title.replace(identifier, "");
  }
  if (duration) {
    const lastIndex = title.lastIndexOf(duration);
    if (lastIndex !== -1) {
      title =
        title.slice(0, lastIndex) + title.slice(lastIndex + duration.length);
    }
  }
  const startRegex = new RegExp("^\\s*" + ob + "-:_|\\s" + cb + "+");
  const endRegex = new RegExp(ob + "-:_|\\s" + cb + "+\\s*$");
  title = title.replace(startRegex, "").replace(endRegex, "").trim();

  return {
    raw: line,
    identifier,
    normalizedIdentifier,
    title: title || "Untitled Episode",
    duration: duration || "24m",
    episodeNumber,
  };
}

export default function BulkUploadTab({
  existingSeasons,
  userEmail,
  onSave,
}: BulkUploadTabProps) {
  const draftScope = useUploadDraftScope();
  const [seasonSelection, setSeasonSelection] = useState<string>(() => {
    const empty = existingSeasons.find((season) => season.episodeCount === 0);
    return empty
      ? empty.id
        ? `existing_id_${empty.id}`
        : `existing_num_${empty.number}`
      : "new";
  });
  const [metadataText, setMetadataText] = useState<string>("");
  const [files, setFiles] = useState<BulkFileState[]>([]);
  const [uploadMethod, setUploadMethod] = useState<"direct" | "background">(
    "direct",
  );
  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef(files);
  filesRef.current = files;

  const draft = useServerDraft(
    `${draftScope}:bulk`,
    {
      metadataText,
      seasonSelection,
      files: files.map(
        ({
          id,
          name,
          size,
          lastModified,
          type,
          normalizedIdentifier,
          progress,
          status,
          videoId,
          jobId,
          transferStage,
          safeToClose,
        }) => ({
          id,
          name,
          size,
          lastModified,
          type,
          normalizedIdentifier,
          progress,
          status,
          videoId,
          jobId,
          transferStage,
          safeToClose,
        }),
      ),
    },
    (saved) => {
      setMetadataText(saved.metadataText || "");
      setSeasonSelection(saved.seasonSelection || "new");
      setFiles(
        (saved.files || []).map((file) => ({
          ...file,
          file: null,
          status:
            file.status === "done"
              ? "done"
              : file.jobId && file.safeToClose
                ? "idle"
                : "error",
          errorMsg:
            file.status === "done" || (file.jobId && file.safeToClose)
              ? undefined
              : "Select this original file again to resume the saved server upload session.",
        })),
      );
    },
  );

  // Clean up active uploads on unmount
  useEffect(() => {
    return () => {
      filesRef.current.forEach((f) => {
        if (f.uploadInstance) {
          void f.uploadInstance.abort().catch(() => {});
        }
      });
    };
  }, []);

  const updateFileState = (id: string, patch: Partial<BulkFileState>) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  // Upload worker
  const startUpload = async (fileState: BulkFileState) => {
    if (
      (!fileState.file && !fileState.jobId) ||
      fileState.status === "uploading" ||
      fileState.status === "done"
    )
      return;
    updateFileState(fileState.id, {
      status: "authorizing",
      errorMsg: undefined,
    });
    const upload = createVideoTransfer({
      file: fileState.file || undefined,
      scope: draftScope,
      slot: `bulk:${fileState.id}`,
      method: uploadMethod,
      jobId: fileState.jobId,
      onUpdate: (state) =>
        updateFileState(fileState.id, {
          status: "uploading",
          progress: Math.round(state.progress),
          jobId: state.id,
          transferStage: state.message,
          transferState: state.state,
          safeToClose: state.safeToClose,
          errorMsg: undefined,
        }),
      onSuccess: (videoId) =>
        updateFileState(fileState.id, {
          videoId,
          status: "done",
          progress: 100,
          transferStage: "Video ready",
          safeToClose: true,
        }),
      onError: (message) =>
        updateFileState(fileState.id, { status: "error", errorMsg: message }),
    });
    updateFileState(fileState.id, { uploadInstance: upload });
    upload.start();
  };

  const handleFileSelection = (selectedFiles: FileList | File[]) => {
    setFiles((previous) => {
      const next = [...previous];
      for (const file of Array.from(selectedFiles)) {
        const index = next.findIndex(
          (saved) =>
            saved.name === file.name &&
            saved.size === file.size &&
            saved.lastModified === file.lastModified,
        );
        if (
          index >= 0 &&
          ["done", "uploading", "authorizing"].includes(next[index].status)
        )
          continue;
        const restored = index >= 0 ? next[index] : undefined;
        const state: BulkFileState = {
          id: restored?.id || Math.random().toString(36).slice(2),
          file,
          name: file.name,
          size: file.size,
          lastModified: file.lastModified,
          type: file.type,
          normalizedIdentifier: getNormalizedIdentifier(file.name),
          progress: restored?.progress || 0,
          status: "idle",
          videoId: restored?.videoId || "",
          jobId: restored?.jobId,
          safeToClose: restored?.safeToClose,
        };
        if (index >= 0) next[index] = state;
        else next.push(state);
      }
      return next;
    });
  };

  const removeFile = (id: string) => {
    setFiles((prev) => {
      const fileState = prev.find((f) => f.id === id);
      if (fileState?.uploadInstance) {
        void fileState.uploadInstance.abort().catch(() => {});
      }
      if (fileState?.jobId && fileState.status !== "done")
        void stagingRequest("cancel", { id: fileState.jobId }).catch(() => {});
      return prev.filter((f) => f.id !== id);
    });
  };

  const retryUpload = (id: string) => {
    const file = filesRef.current.find((entry) => entry.id === id);
    if (!file?.file && !(file?.jobId && file.safeToClose)) {
      fileInputRef.current?.click();
      return;
    }
    updateFileState(id, { status: "idle", errorMsg: undefined });
  };

  // Limit simultaneous transfers so a large selection cannot saturate the
  // browser/network with dozens of full-file requests.
  useEffect(() => {
    if (!draft.ready) return;
    const active = files.filter(
      (file) => file.status === "authorizing" || file.status === "uploading",
    ).length;
    files
      .filter((file) => file.status === "idle")
      .slice(0, Math.max(0, 2 - active))
      .forEach((file) => {
        void startUpload(file);
      });
  }, [files, draft.ready]);

  useEffect(() => {
    const online = () =>
      setFiles((previous) =>
        previous.map((file) =>
          file.status === "error" && file.file && file.uploadInstance
            ? { ...file, status: "idle", errorMsg: undefined }
            : file,
        ),
      );
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      handleFileSelection(e.dataTransfer.files);
    }
  };

  // Live matching calculations
  const matchData = useMemo(() => {
    const lines = metadataText
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)
      .map((line) => parseMetadataLine(line));

    const filesByPattern: Record<string, BulkFileState> = {};
    files.forEach((f) => {
      if (f.normalizedIdentifier) {
        filesByPattern[f.normalizedIdentifier] = f;
      }
    });

    const matched = lines.map((line) => {
      const matchedFile = line.normalizedIdentifier
        ? filesByPattern[line.normalizedIdentifier]
        : null;
      return {
        line,
        file: matchedFile,
      };
    });

    const matchedFileIds = new Set(
      matched.filter((m) => m.file).map((m) => m.file!.id),
    );
    const unmatchedFiles = files.filter((f) => !matchedFileIds.has(f.id));

    return {
      matched,
      unmatchedFiles,
    };
  }, [metadataText, files]);

  // Validation checking
  const allDone =
    matchData.matched.length > 0 &&
    matchData.matched.every((m) => m.file && m.file.status === "done");
  const anyUploading = files.some(
    (f) => f.status === "authorizing" || f.status === "uploading",
  );
  const hasUnmatchedLines = matchData.matched.some((m) => !m.file);

  const handleSave = async () => {
    if (!allDone || saving) return;
    setSaving(true);
    setSaveResult(null);

    const episodesToSave = matchData.matched.map((m) => ({
      title: m.line.title,
      videoId: m.file!.videoId,
      duration: m.line.duration,
    }));

    try {
      const isNewSeason = seasonSelection === "new";
      let seasonId: string | undefined;
      let seasonNumber: number | undefined;

      if (!isNewSeason) {
        if (seasonSelection.startsWith("existing_id_")) {
          seasonId = seasonSelection.replace("existing_id_", "");
        } else {
          seasonNumber = parseInt(
            seasonSelection.replace("existing_num_", ""),
            10,
          );
        }
      }

      await onSave({
        isNewSeason,
        seasonId,
        seasonNumber,
        episodes: episodesToSave,
      });

      setSaveResult({
        ok: true,
        msg: `Added ${episodesToSave.length} episode(s) to the draft. Publish the series when ready.`,
      });
      await draft.clear({
        metadataText: "",
        seasonSelection: "new",
        files: [],
      });
    } catch (err: any) {
      setSaveResult({
        ok: false,
        msg:
          err?.response?.data?.message ||
          "Failed to save bulk upload episodes.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <fieldset disabled={!draft.ready || saving} className="space-y-6 pt-4">
      <DraftStatus
        status={draft.status}
        error={draft.error}
        retry={() => {
          void draft.flush().catch(() => {});
        }}
      />
      <label className="block rounded-xl border border-white/10 p-4 text-sm">
        Upload method
        <select
          aria-label="Bulk upload method"
          value={uploadMethod}
          onChange={(event) =>
            setUploadMethod(event.target.value as "direct" | "background")
          }
          className="glass-inset mt-2 w-full rounded-lg p-3"
        >
          <option value="direct">
            Direct upload — recommended; keep this tab open
          </option>
          <option value="background">
            Background transfer — experimental; uses temporary storage
          </option>
        </select>
        <span className="mt-2 block text-xs text-neutral-400">
          Applies to new uploads. Saved background jobs resume their original
          method.
        </span>
      </label>
      {/* Target Season Selection */}
      <div className="admin-panel glass-surface border border-white/10 rounded-xl p-5">
        <label className="text-xs font-medium   text-[#a1a1a6] mb-2 block">
          Target Season Selection <span className="text-[#a1a1a6]">*</span>
        </label>
        <select
          value={seasonSelection}
          onChange={(e) => setSeasonSelection(e.target.value)}
          className="w-full md:w-80 glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-3 rounded text-sm text-white outline-none cursor-pointer transition-colors duration-200"
        >
          <option value="new">Create New Season</option>
          {existingSeasons.map((s) => {
            const val = s.id
              ? `existing_id_${s.id}`
              : `existing_num_${s.number}`;
            return (
              <option key={val} value={val}>
                Existing Season {s.number}
              </option>
            );
          })}
        </select>
        <p className="text-xs text-[#a1a1a6] mt-2">
          Select whether to ingest these episodes into a new season or choose an
          existing one.
        </p>
      </div>

      {/* Inputs Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Metadata Input */}
        <div className="admin-panel glass-surface border border-white/10 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <h3 className="text-xs font-medium text-white  ">
              1. Episode Metadata
            </h3>
          </div>

          <p className="text-xs text-[#a1a1a6] leading-relaxed">
            Pasted list of episode definitions. Specify the episode identifier,
            title, and duration on each line. Separator dashes are cleaned
            automatically.
          </p>

          <div className="bg-zinc-950 border border-white/10 p-3 rounded-xl">
            <h4 className="text-xs font-medium text-[#a1a1a6]   mb-1.5 flex items-center gap-1.5">
              <Info size={11} className="text-[#a1a1a6]" /> Example Input
              Format:
            </h4>
            <pre className="text-xs font-mono text-[#a1a1a6] bg-black/45 p-2.5 rounded border border-zinc-800 select-all overflow-x-auto leading-relaxed">
              {`E01 Ryomen Sukuna 24m
E02 For Myself 23m
E03 Girl of Steel 24m`}
            </pre>
          </div>

          <div>
            <textarea
              placeholder="Paste episode list here...&#10;E01 Episode Title 24m&#10;E02 Another Title 1h 5m"
              value={metadataText}
              onChange={(e) => setMetadataText(e.target.value)}
              className="w-full glass-inset hover:bg-white/10 border border-white/10 focus:border-[#d571a8] focus:ring-1 focus:ring-[#d571a8] p-4 rounded text-sm text-white font-mono outline-none h-64 resize-none transition-colors duration-200"
            />
          </div>
        </div>

        {/* Right: Video Files dropzone & List */}
        <div className="admin-panel glass-surface border border-white/10 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <h3 className="text-xs font-medium text-white  ">2. Video Files</h3>
          </div>

          <p className="text-xs text-[#a1a1a6] leading-relaxed">
            Select or drag all video files. Their filenames must include
            matching identifiers (e.g. <code>E01</code>) to link them with the
            metadata.
          </p>

          {/* Custom Dropzone */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer transition-colors duration-250 min-h-36 text-center ${
              isDragging
                ? "border-white/20 bg-white/[0.06]"
                : "border-zinc-700 hover:border-white/20 glass-inset hover:bg-white/10"
            }`}
          >
            <Upload
              size={32}
              className={`mb-3 transition-colors ${isDragging ? "text-[#a1a1a6] animate-bounce" : "text-[#a1a1a6] hover:text-white"}`}
            />
            <p className="text-sm font-semibold text-zinc-300">
              Drag & Drop video files here
            </p>
            <p className="text-xs text-[#a1a1a6] mt-1">
              or click to browse local files
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,.mkv"
              multiple
              className="hidden"
              onChange={(e) =>
                e.target.files && handleFileSelection(e.target.files)
              }
            />
          </div>

          {/* Selected Upload List */}
          {files.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              <p className="text-xs font-medium text-[#a1a1a6]  ">
                Selected Files ({files.length})
              </p>
              {files.map((fileState) => {
                const isUploading =
                  fileState.status === "authorizing" ||
                  fileState.status === "uploading";
                return (
                  <div
                    key={fileState.id}
                    className="flex flex-col bg-zinc-900 border border-white/10 px-4 py-3 rounded text-xs gap-1.5"
                  >
                    <div className="flex items-center gap-3">
                      <FileVideo
                        size={16}
                        className={
                          fileState.status === "done"
                            ? "text-[#46d369]"
                            : "text-[#a1a1a6]"
                        }
                      />
                      <span className="truncate flex-1 font-mono text-zinc-200 text-[11px]">
                        {fileState.name}
                      </span>
                      {fileState.normalizedIdentifier && (
                        <span className="bg-white/[0.08] border border-white/10 text-[#a1a1a6] text-xs px-1.5 py-0.5 rounded font-medium  ">
                          {fileState.normalizedIdentifier}
                        </span>
                      )}

                      {/* Action buttons */}
                      {isUploading &&
                        ["uploading_temp", "uploading_main"].includes(
                          fileState.transferState || "",
                        ) && (
                          <button
                            type="button"
                            className="text-xs text-neutral-300 underline"
                            onClick={() => {
                              updateFileState(fileState.id, {
                                status: "paused",
                                transferStage:
                                  "Upload paused. Completed parts are saved.",
                              });
                              void fileState.uploadInstance?.abort();
                            }}
                          >
                            Pause
                          </button>
                        )}
                      {(fileState.status === "error" ||
                        fileState.status === "paused") && (
                        <button
                          type="button"
                          onClick={() => retryUpload(fileState.id)}
                          className="text-[#a1a1a6] hover:text-white flex-shrink-0"
                          title="Resume upload"
                        >
                          <RefreshCw size={13} className="hover:animate-spin" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeFile(fileState.id)}
                        disabled={saving}
                        className="text-[#a1a1a6] hover:text-[#a1a1a6] flex-shrink-0 disabled:opacity-30"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    {fileState.status === "paused" && (
                      <p className="text-xs text-neutral-300">
                        Upload paused. Completed parts are saved; resume when
                        ready.
                      </p>
                    )}
                    {fileState.status === "idle" && (
                      <span className="mt-0.5 text-xs text-[#a1a1a6]">
                        Queued · uploads run two at a time
                      </span>
                    )}
                    {isUploading && (
                      <p role="status" className="text-xs text-neutral-300">
                        {fileState.transferStage || "Preparing upload…"}
                        {fileState.safeToClose
                          ? " Safe to close — the server keeps working."
                          : " Keep this tab open."}
                      </p>
                    )}
                    {isUploading && fileState.errorMsg && (
                      <p role="status" className="text-xs text-amber-200">
                        {fileState.errorMsg}
                      </p>
                    )}
                    {/* Progress Bar */}
                    {isUploading && (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-zinc-800 rounded-full h-1 overflow-hidden">
                          <div
                            className="bg-[#d571a8] h-full rounded-full transition-colors duration-300"
                            style={{
                              width:
                                fileState.safeToClose &&
                                fileState.progress === 0
                                  ? "100%"
                                  : `${fileState.progress}%`,
                            }}
                          />
                        </div>
                        <span className="text-xs text-[#a1a1a6] font-medium tracking-tighter w-7 text-right">
                          {fileState.safeToClose && fileState.progress === 0
                            ? "…"
                            : `${fileState.progress}%`}
                        </span>
                      </div>
                    )}
                    {fileState.status === "done" && (
                      <span className="text-[#46d369] font-medium text-xs   flex items-center gap-1 mt-0.5">
                        <CheckCircle2 size={10} /> Upload Complete
                      </span>
                    )}
                    {fileState.status === "error" && fileState.progress > 0 && (
                      <p className="text-xs text-neutral-400">
                        {fileState.progress}% uploaded · saved on the server
                      </p>
                    )}
                    {fileState.status === "error" && (
                      <span className="text-[#a1a1a6] font-medium text-xs   flex items-center gap-1 mt-0.5">
                        <XCircle size={10} />{" "}
                        {fileState.errorMsg || "Upload Failed"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Reactive Match Preview Card */}
      <div className="admin-panel glass-surface border border-white/10 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-white/10 pb-3">
          <h3 className="text-xs font-medium text-white  ">
            3. Reactive Matching Preview
          </h3>
        </div>

        {matchData.matched.length === 0 ? (
          <div className="text-center py-10 text-[#a1a1a6] border border-dashed border-white/10 rounded">
            <FolderOpen size={24} className="mx-auto mb-2 text-[#85858b]" />
            <p className="text-xs font-semibold">Ready to Match</p>
            <p className="text-xs text-[#85858b] mt-1 ">
              Pasted metadata and dropped video files will align here
              automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-white/10 rounded-xl bg-zinc-950/60">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[#a1a1a6] font-medium glass-inset">
                  <th className="px-5 py-3.5 w-16">ID</th>
                  <th className="px-5 py-3.5">Episode Title</th>
                  <th className="px-5 py-3.5 w-20">Duration</th>
                  <th className="px-5 py-3.5">Matched Video File</th>
                  <th className="px-5 py-3.5 w-24">Status</th>
                </tr>
              </thead>
              <tbody>
                {matchData.matched.map((m, idx) => {
                  const hasMatch = !!m.file;
                  return (
                    <tr
                      key={idx}
                      className="border-b border-zinc-800 hover:bg-white/10 transition-colors duration-150"
                    >
                      <td className="px-5 py-4 font-medium text-[#a1a1a6]">
                        {m.line.normalizedIdentifier || `Line ${idx + 1}`}
                      </td>
                      <td className="px-5 py-4 font-medium text-zinc-200">
                        {m.line.title}
                      </td>
                      <td className="px-5 py-4 text-[#a1a1a6]">
                        {m.line.duration}
                      </td>
                      <td className="px-5 py-4 font-mono text-[11px]">
                        {hasMatch ? (
                          <span className="text-zinc-300">{m.file!.name}</span>
                        ) : (
                          <span className="text-[#a1a1a6] font-semibold ">
                            ⚠️ Missing video file (unmatched)
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        {hasMatch ? (
                          m.file!.status === "done" ? (
                            <span className="text-[#46d369] font-medium flex items-center gap-1  text-xs">
                              <CheckCircle2 size={12} /> Ready
                            </span>
                          ) : m.file!.status === "error" ? (
                            <span className="text-[#a1a1a6] font-medium flex items-center gap-1  text-xs">
                              <XCircle size={12} /> Failed
                            </span>
                          ) : (
                            <span className="text-[#a1a1a6] font-medium flex items-center gap-1.5  text-xs animate-pulse">
                              <Loader2
                                size={12}
                                className="animate-spin text-[#a1a1a6]"
                              />{" "}
                              Uploading
                            </span>
                          )
                        ) : (
                          <span className="text-[#85858b] font-medium  text-xs">
                            —
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Unmatched Files Alert */}
        {matchData.unmatchedFiles.length > 0 && (
          <div className="bg-yellow-500/10 border border-yellow-500/20 text-yellow-500 p-4 rounded-xl text-xs space-y-2">
            <h4 className="font-medium   flex items-center gap-2">
              ⚠️ The following selected files do not match any episode line in
              your text input:
            </h4>
            <ul className="list-disc pl-5 font-mono text-[11px] space-y-1.5 text-zinc-300">
              {matchData.unmatchedFiles.map((uf) => (
                <li key={uf.id}>
                  {uf.name} (extracted identifier:{" "}
                  <strong className="text-yellow-500">
                    {uf.normalizedIdentifier || "none"}
                  </strong>
                  )
                </li>
              ))}
            </ul>
            <p className="text-xs text-[#a1a1a6]">
              To map them, make sure each line in the text area includes the
              corresponding identifier (e.g. <code>E01</code>) present in the
              video file's name.
            </p>
          </div>
        )}
      </div>

      {/* Save Button & Submit Result */}
      {saveResult && (
        <div
          className={`flex items-center gap-2.5 px-4 py-3.5 rounded text-sm font-semibold border ${
            saveResult.ok
              ? "bg-[#46d369]/10 border-[#46d369]/30 text-[#46d369]"
              : "bg-red-500/10 border-red-500/30 text-red-300"
          }`}
        >
          {saveResult.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
          {saveResult.msg}
        </div>
      )}

      {hasUnmatchedLines && (
        <div className="bg-red-500/10 border border-red-500/20 text-red-300 p-4 rounded-xl text-xs font-medium leading-normal">
          Some parsed episode lines are missing matching video files. Make sure
          to upload the matching videos before saving.
        </div>
      )}

      <button
        type="button"
        onClick={handleSave}
        disabled={!allDone || saving || anyUploading}
        className="admin-primary-action w-full bg-[#5a5a60] hover:bg-white/15 disabled:bg-zinc-800 disabled:text-[#85858b] disabled:opacity-40 disabled:cursor-not-allowed py-4 rounded font-medium text-sm   transition-colors duration-150 flex items-center justify-center gap-2  "
      >
        {saving ? (
          <>
            <Loader2 size={16} className="animate-spin" /> Saving Bulk Upload...
          </>
        ) : anyUploading ? (
          <>
            <Loader2 size={16} className="animate-spin" /> Uploading Video
            Files...
          </>
        ) : !allDone ? (
          <>
            <Upload size={16} /> Enter metadata & upload files to match
          </>
        ) : (
          <>
            <Save size={16} /> Add Mapped Episodes to Draft ·{" "}
            {seasonSelection === "new"
              ? "New Season"
              : `Season ${seasonSelection.includes("existing_id_") ? existingSeasons.find((s) => `existing_id_${s.id}` === seasonSelection)?.number : seasonSelection.replace("existing_num_", "")}`}
          </>
        )}
      </button>
    </fieldset>
  );
}
