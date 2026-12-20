"use client";
import { useConfirm } from "@/components/ConfirmDialog";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import axios from "axios";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { Trash2, Pencil, Search, Film, Clock, Tag, Plus } from "lucide-react";
import { useToast } from "@/components/Toast";
import useMovieList from "@/hooks/useMovieList";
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

export default function ManageMoviesPage() {
  const confirmAction = useConfirm();
  const router = useRouter();
  const { data: currentUser } = useCurrentUser();
  const { data: movieList, isLoading, mutate } = useMovieList();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const toast = useToast();

  const handleDelete = async (movieId: string, title: string) => {
    if (!await confirmAction(`Delete "${title}"? Its videos and uploaded images will be deleted from cloud storage. This cannot be undone.`)) return;

    setDeleting(movieId);
    try {
      await axios.delete(`/api/admin/movie/${movieId}`);
      mutate();
    } catch (err) {
      console.error(err);
      toast.error("Failed to delete movie. Please try again.");
    } finally {
      setDeleting(null);
    }
  };

  const filteredMovies = movieList
    ? movieList.filter(
        (movie: any) =>
          movie.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
          movie.genre.toLowerCase().includes(searchTerm.toLowerCase()),
      )
    : [];

  return (
    <div className="admin-page min-h-screen bg-[#141415] text-white px-4 py-8 sm:px-6 sm:py-10 font-sans">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10 border-b border-white/10 pb-6">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push("/admin")}
              className="admin-back w-10 h-10 flex items-center justify-center rounded-full glass-surface border border-white/10 hover:border-white/20 text-white hover:text-[#a1a1a6] transition-colors duration-150 "
            >
              <AiOutlineArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-4xl font-medium tracking-tight">Movies</h1>
              <p className="text-[#a1a1a6] text-sm mt-2">
                {movieList?.length ?? 0} movies on platform
              </p>
            </div>
          </div>

          <div className="catalogue-header-actions">
            {/* Search bar */}
            <div className="relative w-full md:w-80">
              <input
                type="text"
                placeholder="Search by title or genre..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full glass-inset hover:bg-white/15 border-b-2 border-transparent focus:border-[#d571a8] px-4 py-2.5 pl-10 rounded text-sm text-white outline-none transition-colors duration-200 placeholder:text-[#a1a1a6]"
              />
              <Search
                size={16}
                className="absolute left-3.5 top-3.5 text-neutral-500"
              />
            </div>
            <Link
              href="/admin/add-movies"
              className="admin-primary-action catalogue-add-button"
            >
              <Plus size={16} />
              Add movie
            </Link>
          </div>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="admin-panel glass-surface border border-white/10 rounded-xl h-72 animate-pulse"
              />
            ))}
          </div>
        )}

        {/* Empty / Not Found */}
        {!isLoading && filteredMovies.length === 0 && (
          <div className="text-center py-24 glass-surface border border-dashed border-white/10 rounded-xl">
            <Film size={48} className="mx-auto text-[#85858b] mb-4" />
            <p className="text-[#a1a1a6] text-lg font-semibold mb-2">
              No movies found
            </p>
            <p className="text-[#85858b] text-sm mb-6">
              {searchTerm
                ? "Try searching for a different term."
                : "Click below to upload your first movie."}
            </p>
            <button
              onClick={() => router.push("/admin/add-movies")}
              className="admin-primary-action bg-[#5a5a60] hover:bg-white/15 text-white px-6 py-3 rounded font-medium text-xs   transition-colors duration-150  "
            >
              Add your first movie
            </button>
          </div>
        )}

        {/* Cards Grid */}
        {!isLoading && filteredMovies.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredMovies.map((movie: any) => {
              return (
                <div
                  key={movie.id}
                  className="admin-panel glass-surface rounded-xl border border-white/10 overflow-hidden hover:border-zinc-700 transition-colors duration-200 group flex flex-col  "
                >
                  {/* Thumbnail */}
                  <div className="relative h-48 bg-zinc-950 flex items-center justify-center overflow-hidden">
                    {movie.thumbnailUrl ? (
                      <img
                        src={movie.thumbnailUrl}
                        alt={movie.title}
                        className="w-full h-full object-cover  transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-zinc-700 gap-1.5">
                        <Film size={28} />
                        <span className="text-xs  font-medium ">
                          No thumbnail
                        </span>
                      </div>
                    )}

                    {/* Gradient Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#181818] via-transparent to-transparent opacity-60" />
                  </div>

                  {/* Info */}
                  <div className="p-6 flex-1 flex flex-col">
                    <h3 className="text-lg font-medium truncate text-white group-hover:text-[#a1a1a6] transition-colors mb-1">
                      {movie.title}
                    </h3>
                    <p className="text-neutral-500 text-xs line-clamp-2 leading-relaxed mb-4 flex-1">
                      {movie.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#a1a1a6] mb-4 glass-inset p-2.5 rounded border border-white/10">
                      <div className="flex items-center gap-1">
                        <Clock size={13} className="text-[#a1a1a6]" />
                        <span>{movie.duration}</span>
                      </div>
                      <span className="text-zinc-700">|</span>
                      <div className="flex items-center gap-1">
                        <Tag size={13} className="text-[#a1a1a6]" />
                        <span className="truncate max-w-[120px]">
                          {movie.genre}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-white/10 pt-4 mt-auto">
                      <span className="text-xs  font-medium text-[#85858b] ">
                        Published {timeSince(movie.createdAt)}
                      </span>

                      <div className="flex gap-2">
                        <button
                          onClick={() =>
                            router.push(`/admin/movies/${movie.id}`)
                          }
                          className="admin-secondary-action flex items-center justify-center gap-1.5 px-4 py-2"
                        >
                          <Pencil size={13} /> Edit
                        </button>
                        <button
                          onClick={() => handleDelete(movie.id, movie.title)}
                          disabled={deleting === movie.id}
                          className="admin-danger-action flex items-center justify-center gap-1.5 px-4 py-2 disabled:opacity-50"
                          aria-label={`Delete ${movie.title}`}
                        >
                          {deleting === movie.id ? (
                            <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <Trash2 size={13} />
                          )}
                        </button>
                      </div>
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
