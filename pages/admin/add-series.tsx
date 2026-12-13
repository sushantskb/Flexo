"use client";
import { useCatalogueRefresh } from "@/hooks/useCatalogueRefresh";

import React, { useState, useEffect } from "react";
import axios from "axios";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { Plus, Save, Loader2 } from "lucide-react";
import { useToast } from "@/components/Toast";
import { useServerDraft, flushDraftScope } from "@/hooks/useServerDraft";
import DraftStatus from "@/components/DraftStatus";
import { UploadDraftScope } from "@/components/UploadDraftScope";
import { useRouter } from "next/router";

import useGetRegions from "@/hooks/useRegions";
import useCurrentUser from "@/hooks/useCurrentUser";
import type { SeriesEpisode, SeriesSeason, SeriesFormData } from "@/zustand/useSeriesStore";
import VideoUploader from "@/components/VideoUploader";
import ImageUploader from "@/components/ImageUploader";
import BulkUploadTab from "@/components/BulkUploadTab";
import CatalogueMetadataFields from "@/components/CatalogueMetadataFields";
import { normalizeSeriesDraft, mergeMappedEpisodes, seriesDraftErrors } from "@/lib/seriesDraft";
import { emptyCatalogueMetadata } from "@/lib/catalogueMetadata";

const emptyEpisode = (): SeriesEpisode => ({
  number: 1,
  title: "",
  videoId: "",
  duration: "",
});

const emptyForm: Omit<SeriesFormData, "seasons"> = {
  title: "",
  description: "",
  genre: "",
  regionId: "",
  trailerId: "",
  thumbnailUrl: "",
  metadata: emptyCatalogueMetadata(),
};

export default function AdminSeriesPage() {
  const router = useRouter();
  const { data: currentUser } = useCurrentUser();
  const { data: regionsData } = useGetRegions();

  const [isPublishing, setPublishing] = useState(false);

  const toast = useToast();
  const refreshCatalogue = useCatalogueRefresh();

  const [form, setForm] = useState(emptyForm);
  const [seasons, setSeasons] = useState<SeriesSeason[]>([]);
  const [activeTab, setActiveTab] = useState<"manual" | "bulk">("manual");
  const draft = useServerDraft("series:new", { form, seasons, activeTab }, (saved) => {
    setForm({ ...emptyForm, ...saved.form }); setSeasons(normalizeSeriesDraft(saved.seasons || [])); setActiveTab(saved.activeTab || "manual");
  });

  const addSeason = () => {
    setSeasons((prev) => [
      ...prev,
      { number: prev.length + 1, episodes: [{ ...emptyEpisode() }] },
    ]);
  };

  const addEpisode = (sIdx: number) => {
    setSeasons((prev) => {
      const next = [...prev];
      next[sIdx] = {
        ...next[sIdx],
        episodes: [
          ...next[sIdx].episodes,
          { ...emptyEpisode(), number: next[sIdx].episodes.length + 1 },
        ],
      };
      return next;
    });
  };

  const updateEpisode = (sIdx: number, eIdx: number, data: Partial<SeriesEpisode>) => {
    setSeasons((prev) => {
      const next = [...prev];
      next[sIdx] = {
        ...next[sIdx],
        episodes: next[sIdx].episodes.map((ep, i) =>
          i === eIdx ? { ...ep, ...data } : ep
        ),
      };
      return next;
    });
  };

  const handleSaveBulk = async (params: {
    isNewSeason: boolean; seasonNumber?: number;
    episodes: { title: string; videoId: string; duration: string }[];
  }) => {
    const next = mergeMappedEpisodes(seasons, params);
    setSeasons(next); setActiveTab("manual");
    await draft.flush({ form, seasons: next, activeTab: "manual" });
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const readySeasons = normalizeSeriesDraft(seasons);
      const errors = seriesDraftErrors(readySeasons);
      if (errors.length) throw new Error(errors[0]);
      setSeasons(readySeasons);
      await flushDraftScope("series:new");
      const receipt = await draft.flush({ form, seasons: readySeasons, activeTab });
      const response = await axios.post(
        "/api/admin/series",
        { ...form, seasons: readySeasons, draft: receipt }
      );
      if (response.status === 200 || response.status === 201) {
        toast.success("Series published successfully!");
        draft.stop();
        await refreshCatalogue();
        router.push("/admin");
      }
    } catch (err) {
      toast.error(axios.isAxiosError(err) ? err.response?.data?.message || "Error publishing series. Please try again." : err instanceof Error ? err.message : "Error publishing series. Please try again.");
    } finally {
      setPublishing(false);
    }
  };

  const inputCls =
    "w-full border border-white/10 glass-inset px-4 py-3 text-sm text-[#ededed] outline-none transition-colors duration-150";
  const labelCls = "text-sm font-medium text-[#a1a1a6]";

  return (
    <UploadDraftScope.Provider value="series:new">
    <div className="admin-page min-h-screen bg-[#141415] text-white px-4 py-8 sm:px-6 sm:py-10 font-sans">
      <div className="max-w-4xl mx-auto">

        {/* Header */}
        <div className="flex items-center gap-4 mb-10 border-b border-white/10 pb-6">
          <button
            type="button"
            onClick={() => router.back()}
            className="admin-back w-10 h-10 flex items-center justify-center rounded-full glass-surface border border-white/10 hover:border-white/20 text-white hover:text-[#a1a1a6] transition-colors flex-shrink-0 "
          >
            <AiOutlineArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-3xl font-medium tracking-tight">Add series</h1>
            <p className="text-[#a1a1a6] text-sm mt-2">
              Prepare the show details, artwork, seasons, and episodes.
            </p>
          </div>
        </div>

        <DraftStatus status={draft.status} error={draft.error} retry={() => { void draft.flush().catch(() => {}); }} />
        <form onSubmit={(event) => { event.preventDefault(); void handlePublish(); }} className="space-y-6">
          <fieldset disabled={!draft.ready || isPublishing} className="space-y-6">

          {/* Series details Card */}
          <div className="admin-panel glass-surface rounded-xl border border-white/10 p-5 sm:p-8 space-y-6 ">
            <div className="flex items-center gap-2">
              <h2 className="admin-section-title">Series details</h2>
            </div>

            <div className="space-y-1.5">
              <label className={labelCls}>Series Title</label>
              <input
                placeholder="Series Title"
                value={form.title}
                className={inputCls}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <label className={labelCls}>Description</label>
              <textarea
                placeholder="Description"
                value={form.description}
                className={`${inputCls} resize-none`}
                rows={4}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className={labelCls}>Genre</label>
                <input
                  placeholder="Genre"
                  value={form.genre}
                  className={inputCls}
                  onChange={(e) => setForm({ ...form, genre: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelCls}>Region</label>
                <select
                  className={`${inputCls} cursor-pointer`}
                  value={form.regionId}
                  onChange={(e) => setForm({ ...form, regionId: e.target.value })}
                >
                  <option value="">Select Region</option>
                  {regionsData?.map((r: any) => (
                    <option key={r.id} value={r.id}>{r.region}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className={`${labelCls} block`}>Series Trailer</label>
                <VideoUploader onSuccess={(id) => setForm((previous) => ({ ...previous, trailerId: id }))} />
                {form.trailerId && (
                  <p className="text-xs text-green-500 font-semibold">Trailer linked</p>
                )}
              </div>
              <div className="space-y-2">
                <label className={`${labelCls} block`}>Series Thumbnail</label>
                {form.thumbnailUrl && (
                  <div className="relative rounded overflow-hidden aspect-video border border-white/10 w-full max-h-36 bg-zinc-950">
                    <img src={form.thumbnailUrl} alt="thumb" className="w-full h-full object-cover" />
                  </div>
                )}
                <ImageUploader onSuccess={(url) => setForm((previous) => ({ ...previous, thumbnailUrl: url }))} />
                {form.thumbnailUrl && (
                  <p className="text-xs text-green-500 font-semibold">Thumbnail linked</p>
                )}
              </div>
            </div>
          </div>

          <CatalogueMetadataFields kind="series" value={form.metadata} update={(update) => setForm((previous) => ({ ...previous, metadata: update(previous.metadata) }))} />

          {/* Seasons and episodes */}
          <div className="admin-panel glass-surface rounded-xl border border-white/10 p-5 sm:p-8  space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <h2 className="admin-section-title">Seasons and episodes</h2>
                </div>
                <div className="flex gap-1 glass-inset p-1 rounded border border-zinc-700">
                  <button
                    type="button"
                    onClick={() => setActiveTab("manual")}
                    className={`px-4 py-1.5 rounded text-xs font-medium   transition-colors ${
                      activeTab === "manual" ? "glass-cta text-white" : "text-[#a1a1a6] hover:text-white"
                    }`}
                  >
                    Manual
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("bulk")}
                    className={`px-4 py-1.5 rounded text-xs font-medium   transition-colors ${
                      activeTab === "bulk" ? "glass-cta text-white" : "text-[#a1a1a6] hover:text-white"
                    }`}
                  >
                    Bulk Upload
                  </button>
                </div>
              </div>
              {activeTab === "manual" && (
                <button
                  type="button"
                  onClick={addSeason}
                  className="flex items-center gap-1.5 glass-inset hover:bg-white/15 border border-zinc-700 hover:border-white/20 text-white hover:text-[#a1a1a6] px-4 py-2 rounded text-xs   font-medium transition-colors"
                >
                  <Plus size={13} /> Add Season
                </button>
              )}
            </div>

            {activeTab === "manual" ? (
              <div className="space-y-6">
                {seasons.map((season, sIdx) => (
                  <div key={sIdx} className="bg-[#141415] rounded border border-white/10 p-6">
                    <h3 className="text-sm font-medium   text-zinc-300 mb-5">
                      Season {season.number}
                    </h3>
                    <div className="space-y-4">
                      {season.episodes.map((episode, eIdx) => (
                        <div key={eIdx} className="glass-surface p-5 rounded border border-white/10">
                          <p className="text-xs font-medium   text-[#a1a1a6] mb-4">
                            Episode {episode.number}
                          </p>
                          <div className="space-y-3">
                            <input
                              placeholder="Episode Title"
                              value={episode.title}
                              className={inputCls}
                              onChange={(e) => updateEpisode(sIdx, eIdx, { title: e.target.value })}
                            />
                            <input
                              placeholder="Duration (e.g. 42m)"
                              value={episode.duration}
                              className={inputCls}
                              onChange={(e) => updateEpisode(sIdx, eIdx, { duration: e.target.value })}
                            />
                            <VideoUploader
                              onSuccess={(id) => updateEpisode(sIdx, eIdx, { videoId: id })}
                            />
                            {episode.videoId && (
                              <p className="text-xs text-green-500 font-semibold">Video linked ✓</p>
                            )}
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => addEpisode(sIdx)}
                        className="flex items-center gap-2 text-xs text-[#a1a1a6] hover:text-white   font-medium transition"
                      >
                        <Plus size={14} /> Add Episode
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              currentUser?.email && (
                <BulkUploadTab
                  existingSeasons={seasons.map((s) => ({ number: s.number, episodeCount: s.episodes.filter((episode) => episode.title.trim() || episode.videoId || episode.duration.trim()).length }))}
                  userEmail={currentUser.email}
                  onSave={handleSaveBulk}
                />
              )
            )}
          </div>

          <div className="flex gap-4 pt-2">
            <button
              type="button"
              onClick={handlePublish}
              disabled={isPublishing || !draft.ready}
              className="admin-primary-action flex items-center gap-2 bg-[#5a5a60] hover:bg-white/15 disabled:bg-zinc-800 disabled:opacity-50 px-8 py-3 rounded font-medium text-sm   transition-colors duration-150 "
            >
              {isPublishing ? (
                <><Loader2 size={15} className="animate-spin" /> Publishing...</>
              ) : (
                <><Save size={15} /> Publish Series</>
              )}
            </button>
          </div>
          </fieldset>
        </form>
      </div>
    </div>
    </UploadDraftScope.Provider>
  );
}
