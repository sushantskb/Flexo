import { useCallback } from "react";
import { useSWRConfig } from "swr";
import { isCatalogueKey } from "@/lib/catalogueSWR";

export function useCatalogueRefresh() {
  const { mutate } = useSWRConfig();
  return useCallback((except?: string) => mutate((key) => key !== except && isCatalogueKey(key)).catch(() => {}), [mutate]);
}
