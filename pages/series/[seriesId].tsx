"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter } from "next/router";
import axios from "axios";
import usePlaybackWatchTime from "@/hooks/usePlaybackWatchTime";
import { useSelectionStore } from "@/zustand/useSelectStore";
import useSeries from "@/hooks/useSeries";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import NoData from "@/components/NoData";
import MovieHero from "@/components/MovieHero";
import MovieDetailSections from "@/components/MovieDetailSections";
import { normalizeMovie, parseRuntimeMinutes, MovieExtra } from "@/lib/movieDetails";
import {
  MediaPlayer,
  MediaProvider,
  MediaPlayerInstance,
  useMediaStore,
} from "@vidstack/react";

// Modern custom SVGs for 30s Rewind/Forward
const Rewind30Icon = ({ className = "w-10 h-10" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 4a8 8 0 1 0 8 8" />
    <polyline points="12 1 9 4 12 7" />
    <text x="12" y="15" textAnchor="middle" fontSize="7" fontWeight="900" fill="currentColor" stroke="none" fontFamily="sans-serif">
      30
    </text>
  </svg>
);

const Forward30Icon = ({ className = "w-10 h-10" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 4a8 8 0 1 1-8 8" />
    <polyline points="12 1 15 4 12 7" />
    <text x="12" y="15" textAnchor="middle" fontSize="7" fontWeight="900" fill="currentColor" stroke="none" fontFamily="sans-serif">
      30
    </text>
  </svg>
);

// Custom icon overrides removed as we are now using Plyr layout.

// Center Overlay for Rewind 30s, Play/Pause, Forward 30s
const CenterControlsOverlay = ({ playerRef }: { playerRef: React.RefObject<MediaPlayerInstance | null> }) => {
  const { paused, controlsVisible } = useMediaStore();

  const handleRewind = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (playerRef.current) {
      playerRef.current.currentTime = Math.max(0, playerRef.current.currentTime - 30);
    }
  };

  const handleForward = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (playerRef.current) {
      playerRef.current.currentTime = Math.min(
        playerRef.current.duration || 0,
        playerRef.current.currentTime + 30
      );
    }
  };

  const handlePlayPause = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (playerRef.current) {
      if (paused) {
        playerRef.current.play();
      } else {
        playerRef.current.pause();
      }
    }
  };

  return (
    <div
      className={`absolute inset-0 flex items-center justify-center gap-10 md:gap-16 z-40 transition-all duration-300 pointer-events-none ${
        controlsVisible ? "opacity-100 scale-100 visible" : "opacity-0 scale-95 invisible"
      }`}
    >
      {/* Rewind Button */}
      <button
        onClick={handleRewind}
        className="pointer-events-auto p-4 rounded-full bg-black/55 hover:bg-black/80 border border-white/10 hover:scale-110 active:scale-95 transition-all text-white hover:text-[#e50914] shadow-lg focus:outline-none"
        title="Rewind 30s"
      >
        <Rewind30Icon className="w-8 h-8 md:w-10 h-10" />
      </button>

      {/* Play/Pause Button */}
      <button
        onClick={handlePlayPause}
        className="pointer-events-auto p-5 md:p-6 rounded-full bg-black/65 hover:bg-[#e50914]/95 border border-white/20 hover:border-transparent hover:scale-110 active:scale-95 transition-all text-white shadow-xl focus:outline-none flex items-center justify-center"
        title={paused ? "Play" : "Pause"}
      >
        {paused ? (
          <svg viewBox="0 0 24 24" fill="currentColor" className="w-8 h-8 md:w-10 h-10 translate-x-[2px]">
            <path d="M8 5v14l11-7z" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="currentColor" className="w-8 h-8 md:w-10 h-10">
            <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
          </svg>
        )}
      </button>

      {/* Forward Button */}
      <button
        onClick={handleForward}
        className="pointer-events-auto p-4 rounded-full bg-black/55 hover:bg-black/80 border border-white/10 hover:scale-110 active:scale-95 transition-all text-white hover:text-[#e50914] shadow-lg focus:outline-none"
        title="Forward 30s"
      >
        <Forward30Icon className="w-8 h-8 md:w-10 h-10" />
      </button>
    </div>
  );
};
import { PlyrLayout, plyrLayoutIcons } from "@vidstack/react/player/layouts/plyr";
import "@vidstack/react/player/styles/base.css";
import "@vidstack/react/player/styles/plyr/theme.css";
import { ChevronDown } from "lucide-react";
import { FaPlay } from "react-icons/fa";

interface PlayTarget {
  videoUrl: string;
  title: string;
  episodeId: string;
  seasonId: string;
  episodeLabel: string;
  savedTime?: number;
  savedPercentage?: number;
}

export default function SeriesPage() {
  const router = useRouter();
  const { seriesId } = router.query;
  const { data: rawData, error, mutate } = useSeries(seriesId as string);
  const data = useMemo(() => rawData ? {
    ...rawData,
    seasons: (rawData.seasons ?? []).map((season: any, seasonIndex: number) => ({
      ...season,
      number: season.number ?? seasonIndex + 1,
      episodes: (season.episodes ?? []).map((episode: any, episodeIndex: number) => ({
        ...episode, number: episode.number ?? episodeIndex + 1,
      })),
    })),
  } : undefined, [rawData]);
  const { profile } = useSelectionStore();

  const playerRef = useRef<MediaPlayerInstance>(null);
  const hasSeekedRef = useRef(false);
  const nextEpTriggeredRef = useRef(false);
  const watchTime = usePlaybackWatchTime();

  const [clip, setClip] = useState<MovieExtra | null>(null);
  const [activeSeason, setActiveSeason] = useState(0);
  const [playing, setPlaying] = useState<PlayTarget | null>(null);
  const [savedTimes, setSavedTimes] = useState<Record<string, { currentTime: number; percentage: number; updatedAt?: string }>>({});

  // ── Next episode state ─────────────────────────────────────────────────────
  const [nextEpData, setNextEpData] = useState<PlayTarget | null>(null);
  const [showNextEp, setShowNextEp] = useState(false);

  // ── Reset a watched episode's progress to 0 ───────────────────────────────
  const resetEpisodeProgress = useCallback(async (episodeId: string) => {
    if (!episodeId) return;
    try {
      await axios.post("/api/watch-progress", {
        profileId: profile?.id || null,
        contentType: "episode",
        episodeId,
        seriesId,
        title: data?.title || "",
        thumbnailUrl: data?.thumbnailUrl || "",
        episodeLabel: "",
        currentTime: 0,
        duration: 1,
      });
      setSavedTimes((prev) => {
        const next = { ...prev };
        delete next[episodeId];
        return next;
      });
    } catch {}
  }, [profile?.id, seriesId, data?.title, data?.thumbnailUrl]);

  // ── Fetch saved progress ──────────────────────────────────────────────────
  useEffect(() => {
    setSavedTimes({});
    setActiveSeason(0);
    setPlaying(null);
    setClip(null);
    if (!seriesId) return;
    const controller = new AbortController();
    const profileId = profile?.id;
    const url = profileId
      ? `/api/watch-progress?profileId=${profileId}&all=true`
      : `/api/watch-progress?all=true`;
    fetch(url, { signal: controller.signal })
      .then((r) => r.json())
      .then((items: any[]) => {
        if (!Array.isArray(items)) return;
        const map: Record<string, { currentTime: number; percentage: number; updatedAt?: string }> = {};
        items.forEach((item) => {
          if (item.seriesId === seriesId && item.episodeId && item.currentTime > 5)
            map[item.episodeId] = { currentTime: item.currentTime, percentage: item.percentage || 0, updatedAt: item.updatedAt };
        });
        setSavedTimes(map);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [seriesId, profile?.id]);

  // ── Find next episode in season/series ───────────────────────────────────
  const findNextEpisode = useCallback((): PlayTarget | null => {
    if (!playing || !data) return null;
    const seasons = data.seasons ?? [];
    const seasonIdx = seasons.findIndex((s: any) => s.id === playing.seasonId);
    if (seasonIdx === -1) return null;
    const season = seasons[seasonIdx];
    const epIdx = season.episodes.findIndex((e: any) => e.id === playing.episodeId);

    if (epIdx === -1) return null;

    // Next ep in same season
    if (epIdx + 1 < season.episodes.length) {
      const ep = season.episodes[epIdx + 1];
      const label = `S${season.number}:E${ep.number} — ${ep.title}`;
      return {
        videoUrl: ep.videoUrl,
        title: `${data.title} — ${label}`,
        episodeId: ep.id,
        seasonId: season.id,
        episodeLabel: label,
        savedTime: savedTimes[ep.id]?.currentTime || 0,
        savedPercentage: savedTimes[ep.id]?.percentage || 0,
      };
    }

    // Skip seasons that do not have episodes yet.
    for (let index = seasonIdx + 1; index < seasons.length; index++) {
      const nextSeason = seasons[index];
      if (nextSeason.episodes.length > 0) {
        const ep = nextSeason.episodes[0];
        const label = `S${nextSeason.number}:E${ep.number} — ${ep.title}`;
        return {
          videoUrl: ep.videoUrl,
          title: `${data.title} — ${label}`,
          episodeId: ep.id,
          seasonId: nextSeason.id,
          episodeLabel: label,
          savedTime: savedTimes[ep.id]?.currentTime || 0,
          savedPercentage: savedTimes[ep.id]?.percentage || 0,
        };
      }
    }

    return null;
  }, [playing, data, savedTimes]);

  // Compute next episode whenever playing changes
  useEffect(() => {
    if (playing) {
      const next = findNextEpisode();
      setNextEpData(next);
    }
  }, [playing, findNextEpisode]);

  useEffect(() => {
    nextEpTriggeredRef.current = false;
    setShowNextEp(false);
    hasSeekedRef.current = false;
    watchTime.resetPosition();
  }, [playing?.episodeId]);

  // Save progress callback
  const saveProgress = useCallback(async () => {
    if (!playerRef.current || !playing || !data || clip) return;
    const currentTime = playerRef.current.currentTime;
    const duration = playerRef.current.duration;
    if (currentTime < 3 || !duration) return;
    const watchedSecondsDelta = watchTime.takePending();
    try {
      const percentage = duration > 0 ? (currentTime / duration) * 100 : 0;
      await axios.post("/api/watch-progress", {
        profileId: profile?.id || null,
        contentType: "episode",
        episodeId: playing.episodeId,
        seriesId,
        seasonId: playing.seasonId,
        title: data.title,
        thumbnailUrl: data.thumbnailUrl,
        episodeLabel: playing.episodeLabel,
        currentTime,
        duration,
        watchedSecondsDelta,
      });
      setSavedTimes((prev) => ({ ...prev, [playing.episodeId]: { currentTime, percentage, updatedAt: new Date().toISOString() } }));
    } catch { watchTime.restorePending(watchedSecondsDelta); }
  }, [playing, data, profile?.id, seriesId, watchTime.takePending, watchTime.restorePending, clip]);

  // Periodic auto-save progress
  useEffect(() => {
    if (!playing) return;
    const interval = setInterval(() => {
      saveProgress();
    }, 5000);
    return () => clearInterval(interval);
  }, [playing, saveProgress]);

  // Save progress on tab close/backgrounding using keepalive fetch
  useEffect(() => {
    const triggerSave = () => {
      if (!playerRef.current || !playing || !data || clip) return;
      const currentTime = playerRef.current.currentTime;
      const duration = playerRef.current.duration;
      if (currentTime < 3 || !duration) return;
      const watchedSecondsDelta = watchTime.takePending();

      const body = {
        profileId: profile?.id || null,
        contentType: "episode",
        episodeId: playing.episodeId,
        seriesId,
        seasonId: playing.seasonId,
        title: data.title,
        thumbnailUrl: data.thumbnailUrl,
        episodeLabel: playing.episodeLabel,
        currentTime,
        duration,
        watchedSecondsDelta,
      };

      fetch("/api/watch-progress", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        keepalive: true,
      }).catch(() => watchTime.restorePending(watchedSecondsDelta));
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        triggerSave();
      }
    };

    const handlePageHide = () => {
      triggerSave();
    };

    window.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [playing, data, profile?.id, seriesId, watchTime.takePending, watchTime.restorePending, clip]);

  // Seek to saved position on canplay
  const handleCanPlay = useCallback(() => {
    if (hasSeekedRef.current) return;
    if (playing?.savedTime && playing.savedTime > 5 && playerRef.current) {
      if ((playing.savedPercentage || 0) < 99.5) {
        playerRef.current.currentTime = playing.savedTime;
      }
      hasSeekedRef.current = true;
    }
  }, [playing?.savedTime, playing?.savedPercentage]);

  // Time update — show "Next Episode" card at last 1 min
  const handleTimeUpdate = useCallback(() => {
    if (playerRef.current) {
      watchTime.onTimeUpdate(playerRef.current.currentTime, !playerRef.current.paused);
    }
    if (!playerRef.current || nextEpTriggeredRef.current) return;
    const currentTime = playerRef.current.currentTime;
    const duration = playerRef.current.duration;
    if (!duration || duration < 30) return;

    const remaining = duration - currentTime;
    if (remaining <= 60 && remaining > 0 && nextEpData) {
      nextEpTriggeredRef.current = true;
      setShowNextEp(true);
    }
  }, [nextEpData, watchTime.onTimeUpdate]);

  const exitPlayer = async () => {
    await saveProgress();
    setShowNextEp(false);
    setPlaying(null);
  };

  const handlePlayNextNow = async () => {
    if (!nextEpData) return;
    await saveProgress();
    if (playing?.episodeId) {
      resetEpisodeProgress(playing.episodeId);
    }
    setShowNextEp(false);
    setPlaying(nextEpData);
  };

  const handleCancelNextEp = () => {
    setShowNextEp(false);
    nextEpTriggeredRef.current = true;
  };

  // On natural end, go to next episode
  const handleEnded = useCallback(async () => {
    await saveProgress();
    if (nextEpData) {
      if (playing?.episodeId) resetEpisodeProgress(playing.episodeId);
      setPlaying(nextEpData);
    } else {
      exitPlayer();
    }
  }, [nextEpData, playing?.episodeId, saveProgress]);

  const playEpisode = (
    videoUrl: string, title: string, episodeId: string,
    seasonId: string, episodeLabel: string
  ) => {
    setPlaying({
      videoUrl,
      title,
      episodeId,
      seasonId,
      episodeLabel,
      savedTime: savedTimes[episodeId]?.currentTime || 0,
      savedPercentage: savedTimes[episodeId]?.percentage || 0,
    });
  };

  if (error) {
    return <div className="min-h-screen bg-[#08080b] text-white"><Navbar /><div className="pt-24"><NoData variant="series" title="Unable to load this series" description="Please try again to load the series and its episodes." actionLabel="Try again" onAction={() => mutate()} /></div><Footer /></div>;
  }

  if (!data) {
    return (
      <div className="h-screen w-screen bg-[#08080b] flex items-center justify-center text-white">
        <div className="animate-pulse text-zinc-500 font-medium">Loading...</div>
      </div>
    );
  }

  const seasons = data.seasons ?? [];
  const currentSeason = seasons[activeSeason] ?? seasons[0];
  const episodes = seasons.flatMap((season: any) => season.episodes.map((episode: any) => ({ ...episode, season })));
  const requestedEpisode = episodes.find((episode: any) => episode.id === router.query.episodeId);
  const resumeEpisode = episodes.filter((episode: any) => savedTimes[episode.id]?.currentTime > 5 && savedTimes[episode.id]?.percentage < 99.5)
    .sort((a: any, b: any) => (savedTimes[b.id]?.updatedAt ?? "").localeCompare(savedTimes[a.id]?.updatedAt ?? ""))[0];
  const startEpisode = requestedEpisode ?? resumeEpisode ?? episodes[0];
  const resumeProgress = startEpisode && savedTimes[startEpisode.id];
  const details = normalizeMovie({ ...data, maturityRating: data.rating, cast: data.castDetails?.length ? data.castDetails : data.cast });
  // These shared sections render metadata only; series playback always uses an episode.
  const start = (episode: any) => {
    if (!episode) return;
    setActiveSeason(seasons.findIndex((season: any) => season.id === episode.season.id));
    const label = `S${episode.season.number ?? seasons.indexOf(episode.season) + 1}:E${episode.number ?? episode.season.episodes.findIndex((item: any) => item.id === episode.id) + 1} — ${episode.title}`;
    playEpisode(episode.videoUrl, `${data.title} — ${label}`, episode.id, episode.season.id, label);
  };

  return (
    <div className="min-h-screen w-full bg-[#08080b] text-white font-sans">
      {/* Video Player */}
      {(playing || clip) && (
        <div className="fixed inset-0 z-50 bg-black w-screen h-screen">
          <MediaPlayer
            key={clip?.videoUrl ?? playing?.episodeId}
            ref={playerRef}
            autoplay
            title={clip?.title ?? playing?.title}
            src={clip?.videoUrl ?? playing?.videoUrl}
            className="h-full w-full font-sans"
            onCanPlay={clip ? undefined : handleCanPlay}
            onTimeUpdate={clip ? undefined : handleTimeUpdate}
            onSeeked={watchTime.resetPosition}
            onEnded={clip ? () => setClip(null) : handleEnded}
          >
            <MediaProvider />
            <PlyrLayout icons={plyrLayoutIcons} />
            <CenterControlsOverlay playerRef={playerRef} />

            {/* Next Episode Overlay — inside MediaPlayer for fullscreen visibility */}
            {showNextEp && nextEpData && (
              <div
                className="absolute bottom-24 right-6 z-[200] animate-in slide-in-from-bottom-4 duration-300"
                style={{ pointerEvents: "auto" }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-zinc-900/95 backdrop-blur-sm border border-zinc-700/60 rounded-xl overflow-hidden w-72 shadow-2xl">
                  {/* Thumbnail strip */}
                  {data.thumbnailUrl && (
                    <div className="relative w-full h-28">
                      <img
                        src={data.thumbnailUrl}
                        alt={nextEpData.episodeLabel}
                        className="w-full h-full object-cover opacity-70"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-zinc-900 to-transparent" />
                      <div className="absolute bottom-2 left-3 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-wider text-zinc-300 bg-black/60 px-2 py-0.5 rounded">
                        <span className="w-2 h-2 rounded-full bg-[#e50914]" />
                        Next Episode
                      </div>
                    </div>
                  )}

                  <div className="p-4">
                    <p className="text-white font-bold text-sm leading-snug truncate">
                      {data.title}
                    </p>
                    <p className="text-zinc-500 text-[11px] font-semibold truncate mt-0.5">
                      {nextEpData.episodeLabel}
                    </p>

                    <div className="flex items-center gap-3 mt-4">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayNextNow();
                        }}
                        className="flex items-center gap-2 bg-white text-black hover:bg-[#e50914] hover:text-white px-4 py-2.5 rounded-md font-bold text-xs uppercase tracking-wider transition-all flex-1 justify-center cursor-pointer"
                      >
                        <FaPlay size={10} /> Play Now
                      </button>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCancelNextEp();
                      }}
                      className="mt-3 w-full text-center text-[10px] uppercase tracking-wider font-extrabold text-zinc-500 hover:text-zinc-300 transition duration-150 py-1 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            )}
          </MediaPlayer>

          {/* Back button overlaid at top-left */}
          <button
            onClick={clip ? () => setClip(null) : exitPlayer}
            className="absolute top-5 left-5 z-[300] flex items-center gap-2 text-white/80 hover:text-white transition text-sm font-medium"
            style={{ pointerEvents: "auto" }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            Back
          </button>
        </div>
      )}

      {/* Series info + episode list */}
      {!playing && !clip && (
        <>
          <Navbar />
          <MovieHero movie={details}
            resume={resumeProgress && resumeProgress.percentage < 99.5 ? { ...resumeProgress, duration: (parseRuntimeMinutes(startEpisode.duration) ?? 0) * 60 } : null}
            onPlay={() => start(startEpisode)}
            onTrailer={details.trailerUrl ? () => setClip({ title: `${data.title} — Trailer`, videoUrl: details.trailerUrl!, thumbnailUrl: data.thumbnailUrl, description: null, duration: null }) : undefined}
            seriesInfo={{ seasonCount: seasons.length, episodeCount: episodes.length, episodeLabel: startEpisode ? `Up next: ${startEpisode.title}` : "Episodes coming soon" }}
          />
          <section className="relative z-10 mx-auto max-w-7xl px-6 pb-16 pt-8 md:px-12 md:pt-12" aria-labelledby="episodes-heading">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
              <div><p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-fuchsia-300">Explore the series</p><h2 id="episodes-heading" className="text-2xl font-bold">Episodes <span className="ml-2 text-sm font-normal text-neutral-500">{currentSeason?.episodes.length ?? 0} available</span></h2></div>
              {seasons.length > 0 && <label className="relative block w-full text-sm text-neutral-400 sm:w-auto sm:max-w-sm"><span className="sr-only">Select season</span><select value={Math.min(activeSeason, seasons.length - 1)} onChange={(event) => setActiveSeason(Number(event.target.value))} className="w-full appearance-none truncate rounded-xl border border-white/10 bg-[#17131e] py-3 pl-4 pr-12 text-sm font-semibold text-white outline-none transition hover:border-fuchsia-400/40 focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#08080b]">{seasons.map((season: any, index: number) => <option key={season.id} value={index}>Season {season.number ?? index + 1}{season.title ? ` — ${season.title}` : ""}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" /></label>}
            </div>
            {currentSeason?.title && <p className="mb-5 text-sm text-neutral-400">{currentSeason.title}{currentSeason.duration ? ` · ${currentSeason.duration}` : ""}</p>}
            {currentSeason?.episodes.length ? <div className="grid gap-3">
              {currentSeason.episodes.map((episode: any, index: number) => {
                const progress = savedTimes[episode.id];
                const hasSaved = progress?.currentTime > 5 && progress.percentage < 99.5;
                return <button type="button" key={episode.id} onClick={() => start({ ...episode, season: currentSeason })} className="group relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 text-left transition hover:border-fuchsia-500/30 hover:bg-fuchsia-500/[0.06] focus-visible:outline-fuchsia-400 md:gap-6 md:p-5">
                  <span className="hidden w-6 text-center text-sm font-semibold text-neutral-600 sm:block">{String(episode.number ?? index + 1).padStart(2, "0")}</span>
                  {currentSeason.thumbnailUrl && <img src={currentSeason.thumbnailUrl} alt="" className="hidden aspect-video w-28 rounded-lg object-cover md:block" />}
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-fuchsia-500/10 text-fuchsia-300 ring-1 ring-fuchsia-500/20 transition group-hover:bg-fuchsia-500 group-hover:text-white"><FaPlay size={14} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-[10px] font-bold uppercase tracking-wider text-neutral-500">Episode {episode.number ?? index + 1}</span><span className="mt-1 block font-semibold text-white">{episode.title}</span>{hasSaved && <span className="mt-1 block text-xs text-fuchsia-300">Resume from {Math.floor(progress.currentTime / 60)}m {Math.floor(progress.currentTime % 60)}s</span>}</span>
                  {episode.duration && <span className="shrink-0 text-xs text-neutral-400">{episode.duration}</span>}
                  {progress && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-white/5"><span className="block h-full bg-gradient-to-r from-fuchsia-500 to-violet-500" style={{ width: `${Math.max(0, Math.min(100, progress.percentage))}%` }} /></span>}
                </button>;
              })}
            </div> : <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center text-sm text-neutral-400">No episodes available for this season yet.</div>}
          </section>
          <MovieDetailSections movie={details} onPlayClip={setClip} seriesFacts={[{ label: "Seasons", value: String(seasons.length) }, { label: "Episodes", value: String(episodes.length) }, ...(data.rating ? [{ label: "Rated", value: data.rating }] : []), ...(data.releaseYear ? [{ label: "Released", value: String(data.releaseYear) }] : [])]} />
          <Footer />
        </>
      )}
    </div>
  );
}

// parseDuration function removed as watch progress percentage is fetched directly from database records.
