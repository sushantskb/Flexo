"use client";
import { useConfirm } from "@/components/ConfirmDialog";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import axios from "axios";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { Trash2, Pencil, Plus } from "lucide-react";
import { useToast } from "@/components/Toast";
import useSeriesList from "@/hooks/useSeriesList";
import useCurrentUser from "@/hooks/useCurrentUser";

function timeSince(dateStr: string) {
  const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  const days = Math.floor(seconds / 86400);
  if (days < 1) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

function isNewlyAdded(dateStr: string) {
  const days = (Date.now() - new Date(dateStr).getTime()) / 86400000;
  return days <= 7;
}

export default function ManageSeriesPage() {
  const confirmAction = useConfirm();
  const router = useRouter();
  const { data: currentUser } = useCurrentUser();
  const { data: seriesList, isLoading, mutate } = useSeriesList();
  const [deleting, setDeleting] = useState<string | null>(null);
  const toast = useToast();

  const handleDelete = async (seriesId: string, title: string) => {
    if (
      !await confirmAction(
        `Delete "${title}" and all its seasons/episodes? Its videos and uploaded images will be deleted from cloud storage. This cannot be undone.`,
      )
    )
      return;

    setDeleting(seriesId);
    try {
      await axios.delete(`/api/admin/series/${seriesId}`);
      mutate();
    } catch (err) {
      console.error(err);
      toast.error("Failed to delete series. Please try again.");
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="admin-page min-h-screen bg-[#141415] text-white px-4 py-8 sm:px-6 sm:py-10">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center gap-4 mb-10 border-b border-white/10 pb-6">
          <button
            type="button"
            onClick={() => router.push("/admin")}
            className="admin-back"
            aria-label="Back to dashboard"
          >
            <AiOutlineArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-3xl font-medium">Series</h1>
            <p className="text-[#a1a1a6] text-sm mt-1">
              {seriesList?.length ?? 0} series on platform
            </p>
          </div>
          <Link
            href="/admin/add-series"
            className="admin-primary-action catalogue-add-button sm:ml-auto"
          >
            <Plus size={16} />
            Add series
          </Link>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-zinc-800 rounded-xl h-72 animate-pulse"
              />
            ))}
          </div>
        )}

        {/* Empty */}
        {!isLoading && (!seriesList || seriesList.length === 0) && (
          <div className="text-center py-20">
            <p className="text-[#a1a1a6] text-lg mb-4">No series found</p>
            <button
              onClick={() => router.push("/admin/add-series")}
              className="admin-primary-action px-6 py-3"
            >
              Add your first series
            </button>
          </div>
        )}

        {/* Cards Grid */}
        {seriesList && seriesList.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {seriesList.map((series: any) => {
              const seasonCount = series.seasons?.length ?? 0;
              const episodeCount =
                series.seasons?.reduce(
                  (acc: number, s: any) => acc + (s.episodes?.length ?? 0),
                  0,
                ) ?? 0;

              return (
                <div
                  key={series.id}
                  className="admin-panel glass-surface rounded-xl border border-white/10 overflow-hidden hover:border-zinc-600 transition group flex flex-col h-full min-w-0"
                >
                  {/* Thumbnail */}
                  <div className="relative h-44 shrink-0 bg-zinc-900">
                    {series.thumbnailUrl ? (
                      <img
                        src={series.thumbnailUrl}
                        alt={series.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-700 text-sm">
                        No thumbnail
                      </div>
                    )}

                    {/* Badges */}
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1.5">
                      {isNewlyAdded(series.createdAt) && (
                        <span className="rounded-md border border-white/15 glass-inset px-2 py-1 text-xs font-medium text-[#ededed]">
                          New
                        </span>
                      )}
                      {series.lastModifiedNote && (
                        <span className="rounded-md border border-white/15 glass-inset px-2 py-1 text-xs font-medium text-[#ededed]">
                          {series.lastModifiedNote}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Info */}
                  <div className="p-5 flex flex-col flex-1 min-w-0">
                    <h3 className="text-lg font-medium truncate mb-1">
                      {series.title}
                    </h3>
                    <p className="text-[#a1a1a6] text-xs mb-3 line-clamp-2 leading-5 min-h-10">
                      {series.description}
                    </p>

                    <div className="flex items-start gap-3 text-xs leading-5 min-h-10 text-[#a1a1a6] mb-4">
                      <span className="shrink-0 whitespace-nowrap">
                        {seasonCount} {seasonCount === 1 ? "Season" : "Seasons"}
                      </span>
                      <span className="shrink-0 text-[#85858b]" aria-hidden="true">|</span>
                      <span className="shrink-0 whitespace-nowrap">
                        {episodeCount}{" "}
                        {episodeCount === 1 ? "Episode" : "Episodes"}
                      </span>
                      {series.genre && (
                        <>
                          <span className="shrink-0 text-[#85858b]" aria-hidden="true">|</span>
                          <span className="min-w-0 line-clamp-2 break-words" title={series.genre}>{series.genre}</span>
                        </>
                      )}
                    </div>

                    <p className="text-xs leading-5 text-[#85858b] mt-auto mb-4">
                      Added {timeSince(series.createdAt)}
                      {series.updatedAt !== series.createdAt && (
                        <> &middot; Updated {timeSince(series.updatedAt)}</>
                      )}
                    </p>

                    {/* Actions */}
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          router.push(`/admin/manage-series/${series.id}`)
                        }
                        className="admin-secondary-action flex flex-1 items-center justify-center gap-2 px-4 py-2.5"
                      >
                        <Pencil size={14} /> Edit
                      </button>
                      <button
                        onClick={() => handleDelete(series.id, series.title)}
                        disabled={deleting === series.id}
                        className="admin-danger-action flex items-center justify-center gap-2 px-4 py-2.5 disabled:opacity-50"
                        aria-label={`Delete ${series.title}`}
                      >
                        {deleting === series.id ? (
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Trash2 size={14} />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
