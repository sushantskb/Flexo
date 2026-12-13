import { catalogueSWR } from "@/lib/catalogueSWR";
import useSWR from "swr";

import fetcher from "@/lib/fetcher";

const useGetRegions = () => {
    const { data, error, isLoading, mutate } = useSWR(`/api/regions`, fetcher, catalogueSWR);

    return {
        data,
        error,
        isLoading,
        mutate,
    };
};

export default useGetRegions;
