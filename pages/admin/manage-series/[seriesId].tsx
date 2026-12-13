"use client";
import { useCatalogueRefresh } from "@/hooks/useCatalogueRefresh";
import { seriesEditorForm } from "@/lib/catalogueEditor";
import { useServerDraft, flushDraftScope } from "@/hooks/useServerDraft";
import DraftStatus from "@/components/DraftStatus";
import { UploadDraftScope } from "@/components/UploadDraftScope";
import { useUploadDraftScope } from "@/components/UploadDraftScope";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/router";
import axios from "axios";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { Plus, Trash2, Save, ChevronDown, ChevronUp, Upload, CheckCircle2, XCircle, Loader2, FilePlus2 } from "lucide-react";
import useSeries from "@/hooks/useSeries";
import useGetRegions from "@/hooks/useRegions";
import VideoUploader from "@/components/VideoUploader";
import ImageUploader from "@/components/ImageUploader";
import useCurrentUser from "@/hooks/useCurrentUser";
import * as tus from "tus-js-client";
import { authorizeBunnyUpload, bunnyUploadOptions, bunnyUploadError, saveUploadSession } from "@/lib/bunnyUpload";
import BulkUploadTab from "@/components/BulkUploadTab";
import { useToast } from "@/components/Toast";
import CatalogueMetadataFields from "@/components/CatalogueMetadataFields";
import { emptyCatalogueMetadata, metadataFromRecord } from "@/lib/catalogueMetadata";

// ── Types ─────────────────────────────────────────────────────────────────────
type UploadStatus = "idle" | "authorizing" | "uploading" | "done" | "error";

interface EpisodeRow {
  id: string; // local UUID for tracking
  title: string;
  duration: string;
  file: File | null;
  videoId: string;
  progress: number;
  status: UploadStatus;
  errorMsg?: string;
}

function makeRow(): EpisodeRow {
  return {
    id: Math.random().toString(36).slice(2),
    title: "",
    duration: "",
    file: null,
    videoId: "",
    progress: 0,
    status: "idle",
  };
}

// ── Per-row uploader ──────────────────────────────────────────────────────────
function EpisodeRowCard({
  row,
  index,
  userEmail,
  onUpdate,
  onRemove,
  canRemove,
}: {
  row: EpisodeRow;
  index: number;
  userEmail: string;
  onUpdate: (id: string, patch: Partial<EpisodeRow>) => void;
  onRemove: (id: string) => void;
  canRemove: boolean;
}) {
  const draftScope = useUploadDraftScope();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<tus.Upload | null>(null);

  const startUpload = useCallback(
    async (file: File) => {
      onUpdate(row.id, { file, status: "authorizing", progress: 0, videoId: "", errorMsg: undefined });

      try {
        const credentials = await authorizeBunnyUpload(file, draftScope);
        const { videoId } = credentials;
        if (credentials.completed) { onUpdate(row.id, { status: "done", videoId, progress: 100 }); return; }

        onUpdate(row.id, { status: "uploading", progress: Math.floor((credentials.uploadedBytes || 0) / file.size * 100) });

        const upload = new tus.Upload(file, {
          ...bunnyUploadOptions(file, credentials, (message) => onUpdate(row.id, { errorMsg: message })),
          onProgress: (uploaded, total) => {
            onUpdate(row.id, { progress: Math.round((uploaded / total) * 100), errorMsg: undefined });
          },
          onSuccess: async () => {
            try { await saveUploadSession(videoId, { completed: true }); } catch (error) { onUpdate(row.id, { status: "error", errorMsg: error instanceof Error ? error.message : "Could not save checkpoint." }); return; }
            onUpdate(row.id, { status: "done", videoId, progress: 100 });
          },
          onError: (err) => {
            onUpdate(row.id, { status: "error", errorMsg: bunnyUploadError(err) });
          },
        });

        uploadRef.current = upload;
        upload.start();
      } catch (err) {
        onUpdate(row.id, { status: "error", errorMsg: err instanceof Error ? err.message : "Could not authorize upload." });
      }
    },
    [row.id, userEmail, onUpdate]
  );

  useEffect(() => () => { void uploadRef.current?.abort().catch(() => {}); }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void uploadRef.current?.abort().catch(() => {});
      uploadRef.current = null;
      startUpload(file);
    }
  };

  const isUploading = row.status === "authorizing" || row.status === "uploading";
  const isDone = row.status === "done";

  return (
    <div className="group relative glass-surface border border-white/10 hover:border-zinc-700 rounded-xl overflow-hidden transition-colors duration-200">
      <div className="flex items-start gap-4 p-5">
        {/* Episode number badge */}
        <div className="w-8 h-8 rounded-full glass-cta text-white flex items-center justify-center flex-shrink-0 mt-1 text-xs font-medium ">
          {index + 1}
        </div>

        <div className="flex-1 min-w-0 space-y-4">
          {/* Title + Duration row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium   text-[#a1a1a6] mb-1.5 block">
                Episode Title <span className="text-[#a1a1a6]">*</span>
              </label>
              <input
                placeholder="e.g. The Beginning"
                value={row.title}
                onChange={(e) => onUpdate(row.id, { title: e.target.value })}
                className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-2.5 rounded text-sm text-white outline-none transition-colors duration-200 placeholder:text-[#85858b]"
              />
            </div>
            <div>
              <label className="text-xs font-medium   text-[#a1a1a6] mb-1.5 block">
                Duration <span className="text-[#a1a1a6]">*</span>
              </label>
              <input
                placeholder="e.g. 42m or 1h 5m"
                value={row.duration}
                onChange={(e) => onUpdate(row.id, { duration: e.target.value })}
                className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-2.5 rounded text-sm text-white outline-none transition-colors duration-200 placeholder:text-[#85858b]"
              />
            </div>
          </div>

          {/* Video upload area */}
          <div>
            <label className="text-xs font-medium   text-[#a1a1a6] mb-1.5 block">
              Video File <span className="text-[#a1a1a6]">*</span>
            </label>

            {isDone ? (
              <div className="flex items-center gap-3 bg-[#46d369]/10 border border-[#46d369]/30 rounded px-4 py-3.5">
                <CheckCircle2 size={18} className="text-[#46d369] flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[#46d369] text-sm font-medium">Upload complete</p>
                  <p className="text-[#a1a1a6] text-xs font-mono truncate mt-0.5">{row.file?.name}</p>
                </div>
                <button
                  onClick={() => {
                    onUpdate(row.id, { status: "idle", videoId: "", progress: 0, file: null });
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  className="text-[#a1a1a6] hover:text-white text-xs underline font-medium flex-shrink-0"
                >
                  Replace
                </button>
              </div>
            ) : isUploading ? (
              <div className="bg-zinc-950 border border-white/10 rounded px-4 py-3.5">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <Loader2 size={15} className="animate-spin text-[#a1a1a6] flex-shrink-0" />
                  <span className="text-[#a1a1a6] text-sm font-semibold">
                    {row.status === "authorizing" ? "Authorizing..." : row.errorMsg || `Uploading... ${row.progress}%`}
                  </span>
                  <span className="ml-auto text-[#a1a1a6] text-xs font-mono truncate max-w-[200px]">{row.file?.name}</span>
                </div>
                <div className="w-full bg-zinc-800 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-[#d571a8] h-full rounded-full transition-colors duration-300"
                    style={{ width: `${row.progress}%` }}
                  />
                </div>
              </div>
            ) : row.status === "error" ? (
              <div className="flex items-center gap-3 bg-red-950/20 border border-red-500/20 rounded px-4 py-3.5">
                <XCircle size={18} className="text-red-300 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-red-300 text-sm font-medium">Upload failed</p>
                  <p className="text-[#a1a1a6] text-xs mt-0.5">{row.errorMsg}</p>
                </div>
                <button
                  onClick={() => {
                    if (uploadRef.current) {
                      onUpdate(row.id, { status: "uploading", errorMsg: undefined });
                      uploadRef.current.start();
                    } else if (row.file) startUpload(row.file);
                    else fileInputRef.current?.click();
                  }}
                  className="text-zinc-300 hover:text-white text-xs underline font-medium flex-shrink-0"
                >
                  Resume
                </button>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="shrink-0 text-xs text-zinc-300 underline hover:text-white">Choose file</button>
              </div>
            ) : (
              <div
                className="flex flex-col items-center justify-center w-full h-24 border border-dashed border-zinc-700 hover:border-white/20 glass-inset hover:bg-white/10 rounded cursor-pointer transition-colors duration-200 py-4 group/drop"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={18} className="text-[#a1a1a6] group-hover/drop:text-[#a1a1a6] mb-1.5 transition-colors" />
                <p className="text-xs text-[#a1a1a6] group-hover/drop:text-white transition-colors font-medium">
                  Click to select video file
                </p>
                <p className="text-xs text-[#85858b] mt-0.5">MP4 or MKV preferred</p>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>
        </div>

        {/* Remove button */}
        {canRemove && (
          <button
            onClick={() => onRemove(row.id)}
            disabled={isUploading}
            className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full text-[#a1a1a6] hover:text-[#a1a1a6] hover:bg-white/[0.08] transition-colors duration-150 disabled:opacity-30 disabled:cursor-not-allowed mt-1"
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>

      {/* Active upload progress stripe */}
      {isUploading && (
        <div className="absolute bottom-0 left-0 h-[3px] bg-zinc-800 w-full">
          <div
            className="h-full bg-[#5a5a60] transition-colors duration-300"
            style={{ width: `${row.progress}%` }}
          />
        </div>
      )}
    </div>
  );
}

// ── Bulk Episode Upload Panel ──────────────────────────────────────────────────
function BulkEpisodePanel({
  seasonId,
  seriesId,
  seasonNumber,
  userEmail,
  onSuccess,
}: {
  seasonId: string;
  seriesId: string;
  seasonNumber: number;
  userEmail: string;
  onSuccess: (episodes: { title: string; videoId: string; duration: string }[]) => Promise<void>;
}) {
  const [rows, setRows] = useState<EpisodeRow[]>([makeRow()]);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const rowDraft = useServerDraft(`series:${seriesId}:manual:${seasonId}`, {
    rows: rows.map(({ id, title, duration, videoId, progress, status }) => ({ id, title, duration, videoId, progress, status })),
  }, (saved) => setRows((saved.rows || []).map((row) => ({ ...row, file: null, status: row.status === "done" ? "done" : row.title || row.duration || row.videoId ? "error" : "idle", errorMsg: row.status === "done" || !(row.title || row.duration || row.videoId) ? undefined : "Choose the original file again to resume its saved upload session." }))));

  const updateRow = useCallback((id: string, patch: Partial<EpisodeRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const addRow = () => {
    setRows((prev) => [...prev, makeRow()]);
  };

  const allDone = rows.every((r) => r.status === "done");
  const anyUploading = rows.some(
    (r) => r.status === "authorizing" || r.status === "uploading"
  );
  const isValid =
    allDone && rows.every((r) => r.title.trim() && r.duration.trim());

  const handleSubmit = async () => {
    if (!isValid) return;
    setSubmitting(true);
    setSubmitResult(null);
    try {
      await onSuccess(rows.map((row) => ({ title: row.title.trim(), videoId: row.videoId, duration: row.duration.trim() })));
      await rowDraft.clear({ rows: [] });
      setSubmitResult({ ok: true, msg: "Episodes added to draft. Save Changes when ready." });
      setRows([makeRow()]);
    } catch (err: any) {
      setSubmitResult({
        ok: false,
        msg: err?.response?.data?.message || "Failed to save episodes.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <fieldset disabled={!rowDraft.ready || submitting} className="mt-6 pt-6 border-t border-white/10">
      <DraftStatus editing status={rowDraft.status} error={rowDraft.error} retry={() => { void rowDraft.flush().catch(() => {}); }} />
      {/* Section header */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2.5">
          <FilePlus2 size={16} className="text-[#a1a1a6]" />
          <span className="text-xs font-medium text-white/80  ">
            Stage Episodes
          </span>
          <span className="glass-cta text-white text-xs px-2 py-0.5 rounded font-medium  ">
            {rows.length} {rows.length === 1 ? "Episode" : "Episodes"} Queued
          </span>
        </div>
        <button
          onClick={addRow}
          className="flex items-center gap-1.5 text-xs font-medium text-white bg-zinc-900 border border-white/10 hover:bg-white/15 hover:border-transparent px-4 py-2 rounded transition-colors duration-150  "
        >
          <Plus size={13} />
          Add Another
        </button>
      </div>

      {/* Upload hint */}
      <p className="text-xs text-[#a1a1a6] mb-5 leading-relaxed">
        Upload videos for all episodes simultaneously. Once all uploads are complete, click <strong className="text-white">Add to Draft</strong> to add them to the season.
      </p>

      {/* Episode rows */}
      <div className="space-y-4">
        {rows.map((row, idx) => (
          <EpisodeRowCard
            key={row.id}
            row={row}
            index={idx}
            userEmail={userEmail}
            onUpdate={updateRow}
            onRemove={removeRow}
            canRemove={rows.length > 1}
          />
        ))}
      </div>

      {/* Status summary */}
      <div className="mt-5 flex flex-wrap gap-3.5 items-center text-xs text-[#a1a1a6] glass-inset p-3.5 rounded border border-white/10">
        <span className="text-xs  font-medium text-[#a1a1a6] ">Queue status:</span>
        {rows.map((r, i) => (
          <div key={r.id} className="flex items-center gap-1 glass-surface px-2 py-1 rounded border border-zinc-800">
            <span className="text-[#a1a1a6] font-medium">E{i + 1}</span>
            {r.status === "done" && <CheckCircle2 size={13} className="text-[#46d369]" />}
            {(r.status === "authorizing" || r.status === "uploading") && (
              <><Loader2 size={13} className="animate-spin text-[#a1a1a6]" /><span className="text-[#a1a1a6] font-semibold text-xs">{r.progress}%</span></>
            )}
            {r.status === "error" && <XCircle size={13} className="text-[#a1a1a6]" />}
            {r.status === "idle" && <span className="text-zinc-700 text-xs">—</span>}
          </div>
        ))}
      </div>

      {/* Submit result */}
      {submitResult && (
        <div
          className={`mt-4 flex items-center gap-2.5 px-4 py-3 rounded text-sm font-medium border ${
            submitResult.ok
              ? "bg-[#46d369]/10 border-[#46d369]/30 text-[#46d369]"
              : "bg-red-500/10 border-red-500/30 text-red-300"
          }`}
        >
          {submitResult.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
          {submitResult.msg}
        </div>
      )}

      {/* Submit button */}
      <button
        onClick={handleSubmit}
        disabled={!isValid || submitting || anyUploading}
        className="admin-primary-action mt-6 flex items-center gap-2 bg-[#5a5a60] hover:bg-white/15 disabled:bg-zinc-800 disabled:text-[#85858b] disabled:opacity-40 disabled:cursor-not-allowed px-6 py-3.5 rounded font-medium text-sm   transition-colors duration-150 w-full justify-center  "
      >
        {submitting ? (
          <><Loader2 size={16} className="animate-spin" /> Saving Episodes...</>
        ) : anyUploading ? (
          <><Loader2 size={16} className="animate-spin text-white" /> Uploading...</>
        ) : !allDone ? (
          <><Upload size={16} /> Upload all videos first</>
        ) : (
          <><Save size={16} /> Add {rows.length} Episode{rows.length !== 1 ? "s" : ""} to Draft · Season {seasonNumber}</>
        )}
      </button>
    </fieldset>
  );
}

// ── Main edit page ─────────────────────────────────────────────────────────────
export default function EditSeriesPage() {
  const router = useRouter();
  const { seriesId } = router.query;
  const { data, isLoading, mutate } = useSeries(seriesId as string);
  const { data: regionsData } = useGetRegions();
  const { data: currentUser } = useCurrentUser();

  const [form, setForm] = useState({
    title: "",
    description: "",
    genre: "",
    regionId: "",
    trailerId: "",
    thumbnailUrl: "",
    metadata: emptyCatalogueMetadata(),
  });
  const [saving, setSaving] = useState(false);
  const [expandedSeasons, setExpandedSeasons] = useState<Set<string>>(new Set());
  const [addingSeason, setAddingSeason] = useState(false);
  const [activeTab, setActiveTab] = useState<"manual" | "bulk">("manual");
  const toast = useToast();
  const refreshCatalogue = useCatalogueRefresh();
  type StagedEpisode = { title: string; videoId: string; duration: string };
  type StagedSeason = { id: string; number: number; episodes: StagedEpisode[] };
  const [stagedSeasons, setStagedSeasons] = useState<StagedSeason[]>([]);
  const [additions, setAdditions] = useState<Record<string, StagedEpisode[]>>({});
  const draft = useServerDraft(data && typeof seriesId === "string" ? `series:${seriesId}` : null, { form, stagedSeasons, additions, activeTab }, (saved) => {
    setForm(saved.form); setStagedSeasons(saved.stagedSeasons || []); setAdditions(saved.additions || {}); setActiveTab(saved.activeTab || "manual");
  });
  const stageEpisodes = async (seasonId: string, episodes: StagedEpisode[]) => {
    const known = new Set([...stagedSeasons.flatMap((season) => season.episodes.map((episode) => episode.videoId)), ...Object.values(additions).flat().map((episode) => episode.videoId)]);
    episodes = episodes.filter((episode) => !known.has(episode.videoId));
    if (!episodes.length) { await draft.flush(); return; }
    const pending = stagedSeasons.some((season) => season.id === seasonId);
    const nextSeasons = pending ? stagedSeasons.map((season) => season.id === seasonId ? { ...season, episodes: [...season.episodes, ...episodes] } : season) : stagedSeasons;
    const nextAdditions = pending ? additions : { ...additions, [seasonId]: [...(additions[seasonId] || []), ...episodes] };
    setStagedSeasons(nextSeasons); setAdditions(nextAdditions);
    await draft.flush({ form, stagedSeasons: nextSeasons, additions: nextAdditions, activeTab });
  };

  useEffect(() => {
    if (data) {
      const ids = new Set<string>();
      data.seasons?.forEach((s: any) => ids.add(s.id));
      setExpandedSeasons(ids);
    }
  }, [data?.id]);

  useEffect(() => {
    if (data) draft.syncPublished({ form: seriesEditorForm(data), stagedSeasons: [], additions: {}, activeTab });
  }, [data, draft.syncPublished]);

  const toggleSeason = (id: string) => {
    setExpandedSeasons((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleSaveInfo = async () => {
    setSaving(true);
    try {
      await flushDraftScope(`series:${seriesId}`);
      const receipt = await draft.flush();
      await axios.put(`/api/admin/series/${seriesId}`, { ...form, stagedSeasons, additions, draft: receipt });
      const fresh = await mutate();
      if (!fresh) throw new Error("The series was saved, but its latest data could not be loaded. Retry to refresh it.");
      await draft.acceptSaved({ form: seriesEditorForm(fresh), stagedSeasons: [], additions: {}, activeTab });
      setExpandedSeasons(new Set((fresh.seasons || []).map((season: any) => season.id)));
      await refreshCatalogue(`/api/series/${seriesId}`);
      toast.success("Series updated successfully!");
    } catch (err) {
      toast.error(axios.isAxiosError(err) ? err.response?.data?.message || "Failed to update series info." : "Failed to update series info.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddSeason = async () => {
    const number = Math.max(0, ...(data?.seasons || []).map((season: any) => season.number || 0), ...stagedSeasons.map((season) => season.number)) + 1;
    const added = { id: `draft-${crypto.randomUUID()}`, number, episodes: [] };
    const next = [...stagedSeasons, added];
    setStagedSeasons(next); setExpandedSeasons((previous) => new Set([...previous, added.id]));
    await draft.flush({ form, stagedSeasons: next, additions, activeTab });
  };
  const handleSaveBulk = async (params: { isNewSeason: boolean; seasonId?: string; episodes: StagedEpisode[] }) => {
    if (params.isNewSeason) {
      const empty = stagedSeasons.find((season) => season.episodes.length === 0);
      if (empty) { await stageEpisodes(empty.id, params.episodes); setActiveTab("manual"); return; }
      const known = new Set([...stagedSeasons.flatMap((season) => season.episodes.map((episode) => episode.videoId)), ...Object.values(additions).flat().map((episode) => episode.videoId)]);
      params = { ...params, episodes: params.episodes.filter((episode) => !known.has(episode.videoId)) };
      if (!params.episodes.length) { await draft.flush(); return; }
      const number = Math.max(0, ...(data?.seasons || []).map((season: any) => season.number || 0), ...stagedSeasons.map((season) => season.number)) + 1;
      const added = { id: `draft-${crypto.randomUUID()}`, number, episodes: params.episodes };
      const next = [...stagedSeasons, added]; setStagedSeasons(next);
      await draft.flush({ form, stagedSeasons: next, additions, activeTab: "manual" });
    } else if (params.seasonId) await stageEpisodes(params.seasonId, params.episodes);
    else throw new Error("Choose a target season.");
    setActiveTab("manual");
  };

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDeleteSeason = async (seasonId: string, seasonNumber: number) => {
    if (seasonId.startsWith("draft-")) { setStagedSeasons((previous) => previous.filter((season) => season.id !== seasonId)); return; }
    if (deletingId || !confirm(`Permanently delete Season ${seasonNumber}, all its episodes, and their videos from Bunny? This cannot be undone.`)) return;
    setDeletingId(seasonId);
    try {
      await axios.delete(`/api/admin/series/${seriesId}/season`, { data: { seasonId } });
      toast.success("Season and its Bunny videos deleted.");
    } catch (error) {
      toast.error(axios.isAxiosError(error) ? error.response?.data?.message || "Failed to delete season. Please retry." : "Failed to delete season. Please retry.");
    } finally {
      await mutate();
      setDeletingId(null);
    }
  };

  const handleDeleteEpisode = async (episodeId: string) => {
    if (episodeId.startsWith("draft-")) {
      const videoId = episodeId.slice(6);
      setStagedSeasons((previous) => previous.map((season) => ({ ...season, episodes: season.episodes.filter((episode) => episode.videoId !== videoId) })));
      setAdditions((previous) => Object.fromEntries(Object.entries(previous).map(([id, episodes]) => [id, episodes.filter((episode) => episode.videoId !== videoId)])));
      return;
    }
    if (deletingId || !confirm("Permanently delete this episode and its video from Bunny? This cannot be undone.")) return;
    setDeletingId(episodeId);
    try {
      await axios.delete(`/api/admin/series/${seriesId}/episode`, { data: { episodeId } });
      toast.success("Episode and its Bunny video deleted.");
    } catch (error) {
      toast.error(axios.isAxiosError(error) ? error.response?.data?.message || "Failed to delete episode. Please retry." : "Failed to delete episode. Please retry.");
    } finally {
      await mutate();
      setDeletingId(null);
    }
  };

  if (isLoading || !data) {
    return (
      <div className="admin-page min-h-screen bg-[#141415] text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-white/20 border-t-transparent rounded-full animate-spin" />
          <p className="text-[#a1a1a6] text-sm font-medium ">Loading series...</p>
        </div>
      </div>
    );
  }

  const staged = (episodes: StagedEpisode[], offset: number) => episodes.map((episode, index) => ({ ...episode, id: `draft-${episode.videoId}`, number: offset + index + 1, videoUrl: "", pending: true }));
  const seasons = [...(data.seasons ?? []).map((season: any) => ({ ...season, episodes: [...season.episodes, ...staged(additions[season.id] || [], season.episodes.length)] })), ...stagedSeasons.map((season) => ({ ...season, episodes: staged(season.episodes, 0) }))];
  const totalEpisodes = seasons.reduce(
    (a: number, s: any) => a + (s.episodes?.length ?? 0),
    0
  );

  return (
    <UploadDraftScope.Provider value={`series:${seriesId}`}>
    <div className="admin-page min-h-screen bg-[#141415] text-white px-4 py-8 sm:px-6 sm:py-10 font-sans">
      <div className="max-w-5xl mx-auto">
        <DraftStatus editing status={draft.status} error={draft.error} retry={() => { void draft.flush().catch(() => {}); }} />
        <fieldset disabled={!draft.ready || saving} className="space-y-6">
        {/* ── Header ── */}
        <div className="flex items-center gap-4 mb-10 border-b border-white/10 pb-6">
          <button
            onClick={() => router.push("/admin/manage-series")}
            className="admin-back w-10 h-10 flex items-center justify-center rounded-full glass-surface border border-white/10 hover:border-white/20 text-white hover:text-[#a1a1a6] transition-colors flex-shrink-0 "
          >
            <AiOutlineArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-4xl font-medium tracking-tight text-white">{data.title}</h1>
            <p className="text-[#a1a1a6] text-sm mt-2">
              {seasons.length} {seasons.length === 1 ? "season" : "seasons"} &middot; {totalEpisodes} episodes
            </p>
          </div>
        </div>

        {/* ── Series details ── */}
        <div className="admin-panel glass-surface rounded-xl border border-white/10 p-5 sm:p-8 mb-8 space-y-6 ">
          <div className="flex items-center gap-2 mb-2">
            <h2 className="admin-section-title">Series details</h2>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium   text-[#a1a1a6]">Series Title</label>
            <input
              placeholder="Title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-3 rounded text-sm text-white outline-none transition-colors duration-200 placeholder:text-[#a1a1a6]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium   text-[#a1a1a6]">Description</label>
            <textarea
              placeholder="Description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-3 rounded text-sm text-white outline-none h-28 resize-none transition-colors duration-200 placeholder:text-[#a1a1a6]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label className="text-xs font-medium   text-[#a1a1a6]">Genre</label>
              <input
                placeholder="Genre"
                value={form.genre}
                onChange={(e) => setForm({ ...form, genre: e.target.value })}
                className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-3 rounded text-sm text-white outline-none transition-colors duration-200 placeholder:text-[#a1a1a6]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium   text-[#a1a1a6]">Region</label>
              <select
                value={form.regionId}
                onChange={(e) => setForm({ ...form, regionId: e.target.value })}
                className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-3 rounded text-sm text-white outline-none transition-colors duration-200 cursor-pointer text-white"
              >
                <option value="">Select Region</option>
                {regionsData?.map((r: any) => (
                  <option key={r.id} value={r.id}>{r.region}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-white/10">
            <div className="space-y-2">
              <label className="text-xs font-medium   text-[#a1a1a6] block">Trailer Video</label>
              {data.trailerUrl && (
                <div className="flex items-center gap-2 text-xs text-[#a1a1a6] bg-zinc-950 border border-white/10 px-3 py-2.5 rounded">
                  <span className="admin-section-title">Active:</span>
                  <span className="truncate flex-1 font-mono">{data.trailerUrl}</span>
                </div>
              )}
              <VideoUploader onSuccess={(id) => setForm((previous) => ({ ...previous, trailerId: id }))} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium   text-[#a1a1a6] block">Thumbnail Image</label>
              {form.thumbnailUrl && (
                <div className="relative rounded overflow-hidden aspect-video border border-white/10 w-full max-h-36 bg-zinc-950 flex items-center justify-center ">
                  <img src={form.thumbnailUrl} alt="thumb" className="w-full h-full object-cover" />
                </div>
              )}
              <ImageUploader onSuccess={(url) => setForm((previous) => ({ ...previous, thumbnailUrl: url }))} />
            </div>
          </div>

        </div>

        <div className="mb-8 space-y-6">
          <CatalogueMetadataFields kind="series" value={form.metadata} update={(update) => setForm((previous) => ({ ...previous, metadata: update(previous.metadata) }))} />
          <div className="admin-panel glass-surface rounded-2xl p-5 sm:p-6">
            <button onClick={handleSaveInfo} disabled={saving} className="admin-primary-action inline-flex items-center gap-2 px-6 py-3 disabled:opacity-50">
              <Save size={15} /> {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </div>

        {/* ── Seasons and episodes ── */}
        <div className="space-y-4">
          <div className="flex justify-between items-center mb-6 border-b border-white/10 pb-4">
            <div className="flex items-center gap-6">
              <div className="flex items-center gap-2">
                <h2 className="admin-section-title ">Seasons and episodes</h2>
              </div>
              <div className="flex gap-2 glass-surface p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveTab("manual")}
                  className={`px-4 py-1.5 rounded text-xs font-medium   transition-colors ${
                    activeTab === "manual"
                      ? "glass-cta text-white"
                      : "text-[#a1a1a6] hover:text-white"
                  }`}
                >
                  Manage Seasons
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("bulk")}
                  className={`px-4 py-1.5 rounded text-xs font-medium   transition-colors ${
                    activeTab === "bulk"
                      ? "glass-cta text-white"
                      : "text-[#a1a1a6] hover:text-white"
                  }`}
                >
                  Bulk Upload
                </button>
              </div>
            </div>
            {activeTab === "manual" && (
              <button
                onClick={handleAddSeason}
                disabled={addingSeason}
                className="flex items-center gap-2 bg-white text-black px-5 py-2.5 rounded font-medium text-xs   hover:bg-zinc-200 active:scale-95 transition-colors duration-150 disabled:opacity-50 "
              >
                <Plus size={15} /> {addingSeason ? "Adding..." : "Add Season"}
              </button>
            )}
          </div>

          {activeTab === "manual" ? (
            seasons.map((season: any) => {
              const isExpanded = expandedSeasons.has(season.id);

              return (
                <div key={season.id} className="admin-panel glass-surface rounded-xl border border-white/10 overflow-hidden ">
                  {/* Season header */}
                  <div
                    className="flex items-center justify-between px-6 py-5 cursor-pointer hover:bg-zinc-800/20 transition-colors duration-150"
                    onClick={() => toggleSeason(season.id)}
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-8 h-8 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center flex-shrink-0 text-[#a1a1a6]">
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </div>
                      <div>
                        <h3 className="font-medium text-base text-white ">Season {season.number}</h3>
                        <p className="text-xs text-[#a1a1a6] font-medium mt-0.5">
                          {season.episodes?.length ?? 0} {season.episodes?.length === 1 ? "episode" : "episodes"}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSeason(season.id, season.number);
                      }}
                      disabled={!!deletingId}
                      aria-label={`Delete Season ${season.number} and all its episodes`}
                      className="flex items-center justify-center gap-2 rounded-lg border border-red-400/20 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/10 disabled:cursor-wait disabled:opacity-50"
                    >
                      {deletingId === season.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                      {deletingId === season.id ? "Deleting season…" : "Delete season"}
                    </button>
                  </div>

                  {/* Season body */}
                  {isExpanded && (
                    <div className="border-t border-white/10 px-6 pb-8 pt-5">
                      {/* Existing episodes */}
                      {season.episodes?.length > 0 ? (
                        <div className="space-y-2.5 mb-6">
                          {season.episodes.map((ep: any) => (
                            <div
                              key={ep.id}
                              className="flex items-center gap-4 glass-inset border border-white/10 rounded-xl px-5 py-4 group hover:bg-zinc-900 transition-colors duration-150"
                            >
                              <span className="text-xl font-medium text-[#85858b] w-8 text-center flex-shrink-0">
                                {ep.number}
                              </span>
                              <div className="w-20 aspect-video rounded bg-zinc-950 border border-zinc-800 flex items-center justify-center text-[#85858b] group-hover:border-white/20 transition-colors duration-150 flex-shrink-0">
                                <Upload size={16} className="text-[#85858b] group-hover:text-[#a1a1a6] transition-colors" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold text-sm text-white truncate group-hover:text-[#a1a1a6] transition-colors">{ep.title}</p>
                                <p className="text-xs text-[#a1a1a6] mt-1 font-medium">{ep.duration}</p>
                              </div>
                              {ep.videoUrl && (
                                <p className="text-xs text-[#85858b] hover:text-[#a1a1a6] truncate max-w-[180px] hidden md:block font-mono bg-black/30 border border-white/10 px-2 py-0.5 rounded transition-colors">
                                  {ep.videoUrl}
                                </p>
                              )}
                              <button
                                disabled={!!deletingId}
                                aria-label={`Delete episode: ${ep.title}`}
                                onClick={() => handleDeleteEpisode(ep.id)}
                                className="w-8 h-8 flex items-center justify-center rounded-full text-[#85858b] hover:text-[#a1a1a6] hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-wait transition-colors duration-150 flex-shrink-0"
                              >
                                {deletingId === ep.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[#a1a1a6] text-sm mb-6 glass-inset border border-white/10 px-5 py-4 rounded text-center">No episodes added to this season yet.</p>
                      )}

                      {/* Bulk upload panel */}
                      {currentUser?.email && (
                        <BulkEpisodePanel
                          seasonId={season.id}
                          seriesId={seriesId as string}
                          seasonNumber={season.number}
                          userEmail={currentUser.email}
                          onSuccess={(episodes) => stageEpisodes(season.id, episodes)}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            currentUser?.email && (
              <BulkUploadTab
                existingSeasons={seasons.map((s: any) => ({ id: s.id, number: s.number, episodeCount: s.episodes.length }))}
                userEmail={currentUser.email}
                onSave={handleSaveBulk}
              />
            )
          )}

          {seasons.length === 0 && activeTab === "manual" && (
            <div className="text-center py-20 border border-dashed border-white/10 rounded-xl text-[#a1a1a6] glass-surface ">
              <p className="text-sm font-semibold">No seasons yet.</p>
              <p className="text-xs text-[#85858b] mt-1.5  font-medium ">Click "Add Season" to get started.</p>
            </div>
          )}
        </div>
        </fieldset>
      </div>
    </div>
    </UploadDraftScope.Provider>
  );
}
