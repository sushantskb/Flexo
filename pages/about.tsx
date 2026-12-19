import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
export default function About() {
 return <div className="min-h-screen bg-black text-white"><Navbar/><main className="mx-auto max-w-3xl px-6 pb-20 pt-32"><h1 className="text-3xl font-bold">About Flixo</h1><section className="mt-8 rounded-2xl border border-white/10 p-6"><h2 className="text-xl font-semibold">Metadata credits</h2><a href="https://www.themoviedb.org" className="mt-4 inline-block text-cyan-300">The Movie Database (TMDB)</a><p className="mt-3 text-sm text-neutral-400">Cast and crew information and available portrait images are supplied by TMDB.</p><p className="mt-3 text-sm text-neutral-400">This product uses the TMDB API but is not endorsed or certified by TMDB.</p></section></main><Footer/></div>;
}
