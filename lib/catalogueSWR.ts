// Published catalogue data stays current across tabs without polling hidden or
// offline pages. Draft persistence has its own debounce and revision checks.
export const catalogueSWR = {
  revalidateOnFocus: true,
  revalidateOnReconnect: true,
  revalidateIfStale: true,
  refreshInterval: 15000,
  refreshWhenHidden: false,
  refreshWhenOffline: false,
};

export function isCatalogueKey(key: unknown): key is string {
  return typeof key === "string" && /^\/api\/(?:movies|series|regions|categories|search|favourites)(?:[/?]|$)/.test(key);
}
