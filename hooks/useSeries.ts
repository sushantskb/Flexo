import { catalogueSWR } from "@/lib/catalogueSWR";
import useSWR from "swr";
import fetcher from "@/lib/fetcher";

const useSeries = (seriesId: string) => {
  const { data, error, isLoading, mutate } = useSWR(
    seriesId ? `/api/series/${seriesId}` : null,
    fetcher,
    catalogueSWR
  );

  return { data, error, isLoading, mutate };
};

export default useSeries;
