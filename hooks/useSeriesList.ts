import { catalogueSWR } from "@/lib/catalogueSWR";
import fetcher from "@/lib/fetcher";
import useSWR from "swr";

const useSeriesList = () => {
  const { data, error, isLoading, mutate } = useSWR("/api/series", fetcher, catalogueSWR);

  return { data, error, isLoading, mutate };
};

export default useSeriesList;
