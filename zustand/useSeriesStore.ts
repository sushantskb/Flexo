import { create } from 'zustand';
import type { CatalogueMetadata } from '@/lib/catalogueMetadata';

export interface SeriesEpisode {
  number: number;
  title: string;
  videoId: string;
  duration: string;
}

export interface SeriesSeason {
  number: number;
  episodes: SeriesEpisode[];
}

export interface SeriesFormData {
  title: string;
  description: string;
  genre: string;
  regionId: string;
  trailerId: string;
  thumbnailUrl: string;
  metadata: CatalogueMetadata;
  seasons: SeriesSeason[];
}

interface SeriesStore {
  seriesData: SeriesFormData | null;
  isSubmitting: boolean;
  isPublishing: boolean;
  setSeriesData: (data: SeriesFormData) => void;
  setSubmitting: (val: boolean) => void;
  setPublishing: (val: boolean) => void;
  reset: () => void;
}

export const useSeriesStore = create<SeriesStore>((set) => ({
  seriesData: null, isSubmitting: false, isPublishing: false,
  setSeriesData: (seriesData) => set({ seriesData }),
  setSubmitting: (isSubmitting) => set({ isSubmitting }),
  setPublishing: (isPublishing) => set({ isPublishing }),
  reset: () => set({ seriesData: null, isSubmitting: false, isPublishing: false }),
}));
