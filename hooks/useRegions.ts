import { catalogueSWR } from "@/lib/catalogueSWR";
import fetcher from "@/lib/fetcher";
import useSWR from "swr";

const useRegions = () => {
  const { data, error, isLoading, mutate } = useSWR("/api/regions", fetcher, catalogueSWR);

  return {
    data,
    error,
    isLoading,
    mutate,
  };
};

export default useRegions;
