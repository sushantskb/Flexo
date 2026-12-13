import { getBunnyConfig, signBunnyPath } from "@/lib/bunnyConfig";
export default async function signHlsUrl(videoId: string) {
  return signBunnyPath(await getBunnyConfig(), videoId);
}
