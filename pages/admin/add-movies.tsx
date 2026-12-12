"use client";

import React, { useEffect, useState } from "react";
import axios from "axios";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { Save, Loader2 } from "lucide-react";
import { useToast } from "@/components/Toast";
import { useRouter } from "next/router";
import useGetRegions from "@/hooks/useRegions";
import VideoUploader from "@/components/VideoUploader";
import ImageUploader from "@/components/ImageUploader";
import { useMovieStore } from "@/zustand/useMovieStore";
import CatalogueMetadataFields from "@/components/CatalogueMetadataFields";
import { emptyCatalogueMetadata } from "@/lib/catalogueMetadata";

const emptyForm = {
  title: "",
  description: "",
  videoId: "",
  thumbnailUrl: "",
  trailerId: "",
  genre: "",
  duration: "",
  regionId: "",
  metadata: emptyCatalogueMetadata(),
};

export default function AdminMoviesPage() {
  const router = useRouter();
  const { movie, setMovie, clearMovie } = useMovieStore();
  const { data: regionsData } = useGetRegions();

  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const savedDraft = localStorage.getItem("flexo-admin-movie-draft");
    let restored = movie;
    if (savedDraft) {
      try {
        restored = JSON.parse(savedDraft);
      } catch {
        localStorage.removeItem("flexo-admin-movie-draft");
      }
    }
    if (restored) {
      setForm({
        title: restored.title || "",
        description: restored.description || "",
        videoId: restored.videoId || "",
        thumbnailUrl: restored.thumbnailUrl || "",
        trailerId: restored.trailerId || "",
        genre: restored.genre || "",
        duration: restored.duration || "",
        regionId: restored.regionId || "",
        metadata: restored.metadata || emptyCatalogueMetadata(),
      });
    }
    setDraftLoaded(true);
  }, []);

  useEffect(() => {
    if (draftLoaded) localStorage.setItem("flexo-admin-movie-draft", JSON.stringify(form));
  }, [draftLoaded, form]);

  // Phase 1: save uploads + form data into the store
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMovie(form);
    toast.success("Movie data saved! Review and click Publish.");
    setSaving(false);
  };

  // Phase 2: send to API
  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movie) return;
    setSaving(true);
    try {
      const response = await axios.post("/api/admin/movie", form);
      if (response.status === 201) {
        toast.success("Movie published successfully!");
        clearMovie();
        localStorage.removeItem("flexo-admin-movie-draft");
        router.push("/admin/movies");
      }
    } catch (error) {
      toast.error(axios.isAxiosError(error) ? error.response?.data?.message || "Could not publish movie." : "Could not publish movie.");
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full border border-white/10 glass-inset px-4 py-3 text-sm text-[#ededed] outline-none transition-colors duration-150";
  const labelCls = "text-sm font-medium text-[#a1a1a6]";

  return (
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
            <h1 className="text-3xl font-medium tracking-tight">Add movie</h1>
            <p className="text-[#a1a1a6] text-sm mt-2">
              Prepare the artwork, playback, and credits viewers will see.
            </p>
          </div>
        </div>

        {/* Form */}
        <form
          onSubmit={movie ? handlePublish : handleSubmit}
          className="space-y-6"
        >
          <section className="admin-panel glass-surface rounded-2xl p-5 sm:p-8 space-y-6">
          {/* Section title */}
          <div className="flex items-center gap-2 mb-2">
            <h2 className="admin-section-title">
              Movie details
            </h2>
          </div>

          {/* Title */}
          <div className="space-y-1.5">
            <label className={labelCls}>Movie Title</label>
            <input
              type="text"
              placeholder="Enter movie title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
              className={inputCls}
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label className={labelCls}>Description</label>
            <textarea
              placeholder="Enter movie description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
              rows={4}
              className={`${inputCls} resize-none`}
            />
          </div>

          {/* Genre + Duration */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label className={labelCls}>Genre</label>
              <input
                type="text"
                placeholder="Action, Comedy..."
                value={form.genre}
                onChange={(e) => setForm({ ...form, genre: e.target.value })}
                required
                className={inputCls}
              />
            </div>
            <div className="space-y-1.5">
              <label className={labelCls}>Duration</label>
              <input
                type="text"
                placeholder="2h 15m"
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: e.target.value })}
                required
                className={inputCls}
              />
            </div>
          </div>

          {/* Region */}
          <div className="space-y-1.5">
            <label className={labelCls}>Region</label>
            <select
              value={form.regionId}
              onChange={(e) => setForm({ ...form, regionId: e.target.value })}
              required
              className={`${inputCls} cursor-pointer`}
            >
              <option value="">Choose region</option>
              {regionsData?.map(({ id, region }: { id: string; region: string }) => (
                <option key={id} value={id}>{region}</option>
              ))}
            </select>
          </div>

          {/* Uploaders */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-white/10">
            <div className="space-y-2">
              <label className={`${labelCls} block`}>Movie Video File</label>
              <VideoUploader onSuccess={(id) => setForm((f) => ({ ...f, videoId: id }))} />
              {form.videoId && (
                <p className="text-xs text-green-500 font-semibold">Video linked ✓</p>
              )}
            </div>
            <div className="space-y-2">
              <label className={`${labelCls} block`}>Landscape backdrop</label>
              <p className="text-xs text-[#9290a0]">Shown behind the title on the movie detail page.</p>
              {form.thumbnailUrl && (
                <div className="relative rounded overflow-hidden aspect-video border border-white/10 w-full max-h-36 bg-zinc-950">
                  <img src={form.thumbnailUrl} alt="thumb" className="w-full h-full object-cover" />
                </div>
              )}
              <ImageUploader onSuccess={(url) => setForm((f) => ({ ...f, thumbnailUrl: url }))} />
              {form.thumbnailUrl && (
                <p className="text-xs text-green-500 font-semibold">Thumbnail linked</p>
              )}
            </div>
            <div className="space-y-2 md:col-span-2">
              <label className={`${labelCls} block`}>Trailer Video</label>
              <VideoUploader onSuccess={(id) => setForm((f) => ({ ...f, trailerId: id }))} />
              {form.trailerId && (
                <p className="text-xs text-green-500 font-semibold">Trailer linked</p>
              )}
            </div>
          </div>
          </section>

          <CatalogueMetadataFields kind="movie" value={form.metadata} update={(update) => setForm((previous) => ({ ...previous, metadata: update(previous.metadata) }))} />

          {/* Submit */}
          <div className="admin-panel glass-surface rounded-2xl p-5 sm:p-6">
            <button
              type="submit"
              disabled={saving}
              className="admin-primary-action flex items-center gap-2 bg-[#5a5a60] hover:bg-white/15 disabled:bg-zinc-800 disabled:opacity-50 px-8 py-3 rounded font-medium text-sm   transition-colors duration-150 "
            >
              {saving ? (
                <><Loader2 size={15} className="animate-spin" /> Saving...</>
              ) : (
                <><Save size={15} /> {movie ? "Publish Movie" : "Save Movie"}</>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
