"use client";
import { useCatalogueRefresh } from "@/hooks/useCatalogueRefresh";
import { movieEditorForm } from "@/lib/catalogueEditor";

import React, { useState, useEffect } from "react";
import { useServerDraft, flushDraftScope } from "@/hooks/useServerDraft";
import DraftStatus from "@/components/DraftStatus";
import { UploadDraftScope, UploadDraftReady } from "@/components/UploadDraftScope";
import { useRouter } from "next/router";
import axios from "axios";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { Save, Loader2, Film, Image } from "lucide-react";
import { useToast } from "@/components/Toast";
import useMovie from "@/hooks/useMovie";
import useGetRegions from "@/hooks/useRegions";
import VideoUploader from "@/components/VideoUploader";
import ImageUploader from "@/components/ImageUploader";
import CatalogueMetadataFields from "@/components/CatalogueMetadataFields";
import { emptyCatalogueMetadata, metadataFromRecord } from "@/lib/catalogueMetadata";

export default function EditMoviePage() {
  const router = useRouter();
  const { movieId } = router.query;
  const { data: movieData, isLoading, mutate } = useMovie(movieId as string);
  const { data: regionsData } = useGetRegions();

  const [form, setForm] = useState({
    title: "",
    description: "",
    genre: "",
    duration: "",
    regionId: "",
    videoId: "",
    thumbnailUrl: "",
    trailerId: "",
    metadata: emptyCatalogueMetadata(),
  });

  const draft = useServerDraft(movieData && typeof movieId === "string" ? `movie:${movieId}` : null, form, (saved) => setForm(saved));
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const refreshCatalogue = useCatalogueRefresh();

  useEffect(() => {
    if (movieData) draft.syncPublished(movieEditorForm(movieData));
  }, [movieData, draft.syncPublished]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await flushDraftScope(`movie:${movieId}`);
      const receipt = await draft.flush();
      await axios.put(`/api/admin/movie/${movieId}`, { ...form, draft: receipt });
      const fresh = await mutate();
      if (!fresh) throw new Error("The movie was saved, but its latest data could not be loaded. Retry to refresh it.");
      await draft.acceptSaved(movieEditorForm(fresh));
      await refreshCatalogue(`/api/movies/${movieId}`);
      toast.success("Movie updated successfully!");
    } catch (err) {
      toast.error(axios.isAxiosError(err) ? err.response?.data?.message || "Failed to update movie. Please try again." : "Failed to update movie. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || !movieData) {
    return (
      <div className="admin-page min-h-screen bg-[#141415] text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-white/20 border-t-transparent rounded-full animate-spin" />
          <p className="text-[#a1a1a6] text-sm font-medium ">Loading movie details...</p>
        </div>
      </div>
    );
  }

  return (
    <UploadDraftScope.Provider value={`movie:${movieId}`}>
    <UploadDraftReady.Provider value={draft.ready}>
    <div className="admin-page movie-edit-page min-h-screen bg-[#141415] text-white px-4 py-8 sm:px-6 sm:py-10 font-sans">
      <div className="movie-edit-shell max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-4 mb-10 border-b border-white/10 pb-6">
          <button
            onClick={() => router.push("/admin/movies")}
            className="admin-back w-10 h-10 flex items-center justify-center rounded-full glass-surface border border-white/10 hover:border-white/20 text-white hover:text-[#a1a1a6] transition-colors flex-shrink-0 "
          >
            <AiOutlineArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-3xl font-medium tracking-tight">Edit movie</h1>
            <p className="text-[#a1a1a6] text-sm mt-2">
              Currently Editing: <span className="text-white font-mono">{movieData.title}</span>
            </p>
          </div>
        </div>

        <DraftStatus editing status={draft.status} error={draft.error} retry={() => { void draft.flush().catch(() => {}); }} />
        {/* Edit Form */}
        <div className="movie-edit-overview glass-surface"><div className="movie-edit-artwork">{form.thumbnailUrl && <img src={form.thumbnailUrl} alt={`${form.title} backdrop`} />}</div><div><span className="movie-edit-eyebrow">MOVIE WORKSPACE</span><h2>{form.title || "Untitled movie"}</h2><p>{[form.genre, form.duration].filter(Boolean).join(" · ")}</p><p className="movie-edit-caption">Update the story, artwork and cast. Your edits save as a draft.</p></div></div>
        <nav className="movie-edit-navigation" aria-label="Movie editor sections">{[["movie-details", "Story"], ["movie-media", "Video & backdrop"], ["release-details-heading", "Artwork & release"], ["credits-heading", "Cast & production"], ["playback-heading", "Languages"], ["extras-heading", "Bonus content"]].map(([id, title]) => <a key={id} href={`#${id}`}>{title}</a>)}</nav>
        <div id="tmdb-import-top" className="mb-6" />
        <form onSubmit={handleSave} className="space-y-6"><fieldset disabled={!draft.ready || saving} className="space-y-6">
          <section id="movie-details" className="admin-panel glass-surface rounded-2xl p-5 sm:p-8 space-y-6">
          <div className="flex items-center gap-2 mb-2">
            <h2 className="admin-section-title">Movie details</h2>
          </div>

          {/* Title */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium   text-[#a1a1a6]">Movie Title</label>
            <input
              type="text"
              placeholder="e.g. Inception"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
              className="w-full border border-white/10 glass-inset px-4 py-3 text-sm text-[#ededed] outline-none transition-colors duration-150"
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium   text-[#a1a1a6]">Description</label>
            <textarea
              placeholder="Movie description..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
              rows={4}
              className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-3 rounded text-sm text-white outline-none resize-none transition-colors duration-200"
            />
          </div>

          {/* Genre and Duration Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label className="text-xs font-medium   text-[#a1a1a6]">Genre</label>
              <input
                type="text"
                placeholder="Action, Sci-Fi..."
                value={form.genre}
                onChange={(e) => setForm({ ...form, genre: e.target.value })}
                required
                className="w-full border border-white/10 glass-inset px-4 py-3 text-sm text-[#ededed] outline-none transition-colors duration-150"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium   text-[#a1a1a6]">Duration</label>
              <input
                type="text"
                placeholder="2h 28m"
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: e.target.value })}
                required
                className="w-full border border-white/10 glass-inset px-4 py-3 text-sm text-[#ededed] outline-none transition-colors duration-150"
              />
            </div>
          </div>

          {/* Region */}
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

          {/* Uploaders */}
          <div id="movie-media" className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-white/10">
            {/* Video File */}
            <div className="space-y-2">
              <label className="text-xs font-medium   text-[#a1a1a6] block">Movie Video File</label>
              {movieData.videoUrl && (
                <div className="flex items-center gap-2 text-xs text-zinc-450 bg-zinc-950 border border-white/10 px-3 py-2.5 rounded">
                  <Film size={14} className="text-[#a1a1a6]" />
                  <span className="truncate flex-1 font-mono text-[#a1a1a6]">{movieData.videoUrl}</span>
                </div>
              )}
              <VideoUploader slot="feature" onSuccess={(id) => setForm((f) => ({ ...f, videoId: id }))} />
              {form.videoId && (
                <p className="text-xs text-green-500 font-semibold">New video linked ✓</p>
              )}
            </div>

            {/* Thumbnail */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-[#a1a1a6] block">Landscape backdrop</label>
              <p className="text-xs text-[#9290a0]">Shown behind the title on the movie detail page.</p>
              {form.thumbnailUrl && (
                <div className="relative rounded overflow-hidden aspect-video border border-white/10 w-full max-h-36 bg-zinc-950 flex items-center justify-center ">
                  <img src={form.thumbnailUrl} alt="thumb" className="w-full h-full object-cover" />
                </div>
              )}
              <ImageUploader onSuccess={(url) => setForm((f) => ({ ...f, thumbnailUrl: url }))} />
            </div>

            {/* Trailer */}
            <div className="space-y-2 md:col-span-2">
              <label className="text-xs font-medium   text-[#a1a1a6] block">Trailer Video</label>
              {movieData.trailerUrl && (
                <div className="flex items-center gap-2 text-xs text-zinc-450 bg-zinc-950 border border-white/10 px-3 py-2.5 rounded mb-1">
                  <Film size={14} className="text-[#a1a1a6]" />
                  <span className="truncate flex-1 font-mono text-[#a1a1a6]">{movieData.trailerUrl}</span>
                </div>
              )}
              <VideoUploader slot="trailer" onSuccess={(id) => setForm((f) => ({ ...f, trailerId: id }))} />
              {form.trailerId && (
                <p className="text-xs text-green-500 font-semibold">New trailer linked ✓</p>
              )}
            </div>
          </div>
          </section>

          <CatalogueMetadataFields onTextImport={(text) => setForm(previous => ({ ...previous,
              ...Object.fromEntries(Object.entries(text).filter(([key, value]) => value && key in previous && !previous[key as keyof typeof previous]))
            }))} kind="movie" value={form.metadata} update={(update) => setForm((previous) => ({ ...previous, metadata: update(previous.metadata) }))} />

          {/* Submit */}
          <div className="movie-edit-save glass-surface"><span><strong>Ready to update?</strong><small>Save changes to update the published movie.</small></span>
            <button
              type="submit"
              disabled={saving}
              className="admin-primary-action flex items-center gap-2 bg-[#5a5a60] hover:bg-white/15 disabled:bg-zinc-800 disabled:opacity-50 px-8 py-3 rounded font-medium text-sm   transition-colors duration-150  "
            >
              {saving ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Save size={15} /> Save Changes
                </>
              )}
            </button>
          </div>
        </fieldset></form>
      </div>
    </div>
    </UploadDraftReady.Provider>
    </UploadDraftScope.Provider>
  );
}
