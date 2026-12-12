import { useRouter } from "next/router";
import MovieCard from "./MovieCard";
import SeriesCard from "./SeriesCard";
import { useInView } from "@/hooks/useInView";

type TrendingTitle = Record<string, any> & { id: string; contentType: "movie" | "series" };

export default function TrendingList({ data }: { data: TrendingTitle[] }) {
  const router = useRouter();
  const [ref, isInView, hasVisited] = useInView({ threshold: 0.1, rootMargin: "0px 0px -40px 0px" });
  return (
    <div ref={ref} className={`px-6 md:px-16 mt-8 ${hasVisited ? "row-shown" : isInView ? "row-enter-active" : "row-enter"}`}>
      <h2 className="section-title text-white text-2xl md:text-3xl font-bold mb-5">Trending Now</h2>
      {!data?.length && <p className="text-neutral-400">Titles will appear here after they reach the watch time minimum.</p>}
      <div className="flex gap-5 overflow-x-auto scrollbar-hide smooth-scroll pb-2">
        {data.map((title) => (
          <div
            key={`${title.contentType}:${title.id}`}
            onClick={() => router.push(title.contentType === "movie" ? `/watch/${title.id}` : `/series/${title.id}`)}
            className="flex-shrink-0 w-[150px] sm:w-[170px] md:w-[190px]"
          >
            {title.contentType === "movie" ? <MovieCard data={title} /> : <SeriesCard data={title} />}
          </div>
        ))}
      </div>
    </div>
  );
}
