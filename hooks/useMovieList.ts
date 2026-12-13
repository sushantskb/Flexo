import { catalogueSWR } from "@/lib/catalogueSWR";
import fetcher from "@/lib/fetcher";
import useSWR from "swr";

const useMovieList = () => {
  const { data, error, isLoading, mutate } = useSWR("/api/movies", fetcher, catalogueSWR);

  return {
    data,
    error,
    isLoading,
    mutate,
  };
};

export default useMovieList;
