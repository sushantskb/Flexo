import {migrationTabFor,canRetryMigration,type MigrationTab} from "@/lib/bunnyMigrationView";
import { useConfirm } from "@/components/ConfirmDialog";
import { useEffect, useState } from "react";
import axios from "axios";
import useSWR from "swr";
import { ArrowRight, CheckCircle2, CloudUpload, Loader2, Pause, Play, RefreshCw, Server, XCircle } from "lucide-react";
import fetcher from "@/lib/fetcher";

type Item = { oldId: string; newId: string | null; title: string; status: string; sourceKind: string | null; lastError: string | null };
type Status = {
  active: { libraryId: string; hostname: string } | null;
  configurationError: string | null;
  job: { runId: string; status: string; allowMp4: boolean; lastError: string | null; destination: { libraryId: string; hostname: string }; items: Item[] } | null;
};
const endpoint = "/api/admin/bunny-migration";
const ongoing = ["scanning", "copying", "switching"];
const labels: Record<string, string> = { scanning: "Reading source library", copying: "Copying and verifying videos", switching: "Switching your catalogue", blocked: "Needs attention", completed: "Migration complete", cancelled: "Migration cancelled", pending: "Waiting to copy", locating: "Finding imported video", encoding: "Encoding", ready: "Verified", error: "Needs attention" };
const initialForm = { libraryId: "", apiKey: "", hostname: "", tokenKey: "" };

export default function VideoHostingPage() {
  const confirmAction = useConfirm();
  const { data, error, mutate } = useSWR<Status>(endpoint, fetcher, { refreshInterval: 5000, revalidateOnFocus: true });
  const [form, setForm] = useState(initialForm);
  const [allowMp4, setAllowMp4] = useState(false);
  const [uploadsFinished, setUploadsFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<MigrationTab>("progress");
  const job = data?.job;
  const active = !!job && !["completed", "cancelled"].includes(job.status);
  const working = !!job && ongoing.includes(job.status);

  // Each request advances one persisted step. Closing this page pauses new
  // steps; reopening it resumes. Bunny's accepted encodes continue independently.
  useEffect(() => {
    if (!working || paused) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const advance = async () => {
      try {
        const response = await axios.post<Status>(endpoint, { action: "advance" });
        if (!stopped) { await mutate(response.data, false); setNotice(""); }
      } catch (err) {
        if (!stopped) {
          setNotice(axios.isAxiosError(err) ? err.response?.data?.message || "Connection interrupted. Resume to retry the saved migration." : "Connection interrupted. Resume to retry.");
          setPaused(true);
        }
      }
      if (!stopped) timer = setTimeout(advance, 1500);
    };
    advance();
    return () => { stopped = true; clearTimeout(timer); };
  }, [working, paused, job?.runId, mutate]);

  const command = async (action: "start" | "retry" | "cancel") => {
    if (busy) return;
    if (action === "cancel" && !await confirmAction("Stop this migration? The old library remains active. Copies already imported into the destination will be kept.")) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await axios.post<Status>(endpoint, { action, ...(action === "start" ? { destination: form, allowMp4, uploadsFinished } : {}) });
      await mutate(response.data, false);
      setPaused(false);
      if (action === "start") { setForm(initialForm); setUploadsFinished(false); }
    } catch (err) {
      setNotice(axios.isAxiosError(err) ? err.response?.data?.message || "Could not update the migration. Try again." : "Could not update the migration. Try again.");
    } finally { setBusy(false); }
  };

  const ready = job?.items.filter((item) => item.status === "ready").length ?? 0;
  const failed = job?.items.filter((item) => item.status === "error").length ?? 0;
  const total = job?.items.length ?? 0;
  const sourceAccessError = job?.items.find(item => item.lastError && /(?:Source CDN denied access|video file returned 403)/.test(item.lastError));
  const inProgress = total - ready - failed;
  const filteredItems = job?.items.filter(item => migrationTabFor(item.status) === tab) || [];
  const retryAllowed = !!job && canRetryMigration(job.status, busy);
  useEffect(() => {
    if (!job) return;
    setTab(job.items.some(item => migrationTabFor(item.status) === "progress") ? "progress" : job.items.some(item => item.status === "error") ? "failed" : "completed");
  }, [job?.runId]);
  const percent = job?.status === "completed" ? 100 : total ? Math.round(ready / total * 100) : 0;
  const fieldClass = "mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-sm text-white outline-none focus:border-fuchsia-400 focus:ring-1 focus:ring-fuchsia-400 disabled:opacity-50";

  return (
    <main className="admin-page min-h-screen text-white">
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <p className="mb-3 text-sm text-neutral-400">Flixo Studio / Video Hosting</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Move your video library</h1>
        <p className="mt-4 max-w-3xl text-sm leading-6 text-neutral-400">Enter the destination library credentials to copy your videos, verify playback, and switch hosting. Your movies, episodes, profiles, and watch progress keep their existing identities.</p>
        {error && <p role="alert" className="mt-6 rounded-xl border border-red-400/20 p-4 text-sm text-red-300">{axios.isAxiosError(error) ? error.response?.data?.message || "Could not load hosting settings." : "Could not load hosting settings."} <button className="underline" onClick={() => mutate()}>Retry</button></p>}
        {!data && !error && <p role="status" className="mt-8 flex items-center gap-2 text-neutral-400"><Loader2 className="animate-spin" size={18} /> Loading hosting settings…</p>}
        {data && <>
          <section className="glass-surface my-8 flex flex-wrap items-center gap-4 rounded-2xl p-6">
            <Server className="text-fuchsia-300" size={24} />
            <div><h2 className="text-sm font-semibold">Active library</h2>{data.active ? <p className="mt-1 break-all text-sm text-neutral-400">Library {data.active.libraryId} · {data.active.hostname}</p> : <p role="alert" className="mt-1 text-sm text-red-300">{data.configurationError}</p>}</div>
          </section>

          {!active && <form onSubmit={(event) => { event.preventDefault(); command("start"); }} className="glass-surface rounded-2xl p-6 sm:p-8">
            <div className="flex items-center gap-3"><CloudUpload size={22} className="text-fuchsia-300" /><h2 className="text-xl font-semibold">Destination library</h2></div>
            <p className="mt-3 text-sm leading-6 text-neutral-400">Find the library ID, library API key, CDN hostname, and token authentication key in the new video library’s settings. Use the library API key, rather than the account API key.</p>
            <fieldset disabled={busy || !data.active} className="mt-6 grid gap-5 sm:grid-cols-2">
              <label className="text-sm">Library ID<input required inputMode="numeric" pattern="[0-9]+" value={form.libraryId} onChange={(event) => setForm({ ...form, libraryId: event.target.value })} className={fieldClass} placeholder="123456" /></label>
              <label className="text-sm">CDN hostname<input required value={form.hostname} onChange={(event) => setForm({ ...form, hostname: event.target.value })} className={fieldClass} placeholder="vz-example.b-cdn.net" /></label>
              <label className="text-sm">Library API key<input required type="password" autoComplete="off" value={form.apiKey} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} className={fieldClass} /></label>
              <label className="text-sm">CDN token authentication key<input type="password" autoComplete="off" value={form.tokenKey} onChange={(event) => setForm({ ...form, tokenKey: event.target.value })} className={fieldClass} /><span className="mt-2 block text-xs text-neutral-500">Leave blank only if CDN token authentication is disabled.</span></label>
              <div className="space-y-4 sm:col-span-2">
                <p className="rounded-xl border border-white/10 bg-black/20 p-4 text-sm leading-6 text-neutral-400">Enable <strong className="text-white">Keep original files</strong> in the destination library before migrating, so you can move these videos again later. Existing source originals must still be accessible.</p>
                <label className="flex items-start gap-3 text-sm leading-6 text-neutral-300"><input type="checkbox" checked={allowMp4} onChange={(event) => setAllowMp4(event.target.checked)} className="mt-1 accent-fuchsia-500" />Allow the highest available MP4 fallback when an original is missing. This re-encodes an already compressed video and may reduce quality.</label>
                <label className="flex items-start gap-3 text-sm leading-6 text-neutral-300"><input required type="checkbox" checked={uploadsFinished} onChange={(event) => setUploadsFinished(event.target.checked)} className="mt-1 accent-fuchsia-500" />All current uploads are finished. I’m ready to pause catalogue changes until this migration completes or is cancelled.</label>
                <button disabled={busy || !uploadsFinished} type="submit" className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-500 to-violet-600 px-6 py-3 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50">{busy ? <Loader2 size={17} className="animate-spin" /> : <ArrowRight size={17} />}{busy ? "Validating credentials…" : "Transfer & Switch"}</button>
              </div>
            </fieldset>
          </form>}

          {job && <section className="glass-surface mt-8 rounded-2xl p-6 sm:p-8" aria-labelledby="migration-heading">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div><h2 id="migration-heading" className="flex items-center gap-2 text-xl font-semibold">{job.status === "completed" && <CheckCircle2 className="text-emerald-400" size={22} />}{paused && working ? "Migration paused" : labels[job.status] || job.status}</h2><p className="mt-2 break-all text-sm text-neutral-400">Destination: library {job.destination.libraryId} · {job.destination.hostname}</p></div>
              {active && <div className="flex flex-wrap gap-2">
                {working && <button type="button" disabled={busy||job.status==="switching"} onClick={() => setPaused(!paused)} className="flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm">{paused ? <Play size={15} /> : <Pause size={15} />}{paused ? "Resume" : "Pause"}</button>}
                {job.status === "blocked" && <button type="button" disabled={!retryAllowed} onClick={() => command("retry")} className="flex items-center gap-2 rounded-lg border border-fuchsia-400/30 px-3 py-2 text-sm text-fuchsia-200 disabled:opacity-50"><RefreshCw size={15} /> {ready===total&&total>0&&!failed?"Retry final switch":"Retry failed steps"}</button>}
                {job.status !== "switching" && <button type="button" disabled={busy} onClick={() => command("cancel")} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-neutral-400 disabled:opacity-50">Cancel migration</button>}
              </div>}
            </div>
            <div className="mt-6 flex justify-between text-sm"><span className="text-neutral-400">{ready} / {total} videos verified{job.status === "scanning" ? " · reading inventory…" : ""}</span><span className="text-fuchsia-300">{percent}%</span></div>
            <div role="progressbar" aria-label="Videos verified" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-all" style={{ width: `${percent}%` }} /></div>
            {active && <p className="mt-4 text-xs leading-5 text-neutral-400">Keep this page open to advance the transfer. Progress is saved after each step; reopening the page resumes it. The video server continues accepted imports and encodes while this page is closed. The original library stays active until verification and the final switch succeed.</p>}
            {job.status === "completed" && <p role="status" className="mt-4 text-sm text-emerald-300">Your catalogue and future uploads now use the destination library. Refresh any open viewer pages to load the new links. The old library has been kept intact.</p>}
            {job.status === "cancelled" && <p className="mt-4 text-sm text-neutral-400">The original library remains active. Imported destination copies have been kept.</p>}
            {job.lastError && <p role="alert" className="mt-5 rounded-xl border border-amber-400/20 bg-amber-500/5 p-4 text-sm text-amber-200">{sourceAccessError ? "Source Bunny CDN is returning HTTP 403. Verify the SOURCE library's CDN token key (not its API or embed key), direct-file access, and allowed-domain settings. After correcting settings, retry. If credentials changed, cancel this migration and start a new one to capture them; existing source videos remain intact." : job.lastError}</p>}
            {failed > 0 && <p className="mt-4 text-sm text-amber-200">{failed} videos need attention. Fix the issue described below, then retry when this batch finishes.</p>}
            {total > 0 && <>
              <div role="tablist" aria-label="Migration videos" className="mt-6 flex flex-wrap gap-2 border-b border-white/10 pb-4">
                {([{id:"completed",label:"Completed",count:ready},{id:"progress",label:"In progress",count:inProgress},{id:"failed",label:"Failed",count:failed}] as const).map(group => <button key={group.id} id={`migration-tab-${group.id}`} role="tab" type="button" aria-selected={tab===group.id} aria-controls="migration-video-panel" onClick={()=>setTab(group.id)} className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm ${tab===group.id?"border-fuchsia-300/60 bg-fuchsia-400/15 text-fuchsia-100":"border-white/10 text-neutral-400 hover:bg-white/5"}`}>{group.label}<span className="rounded-md bg-white/10 px-2 py-0.5 text-xs">{group.count}</span></button>)}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-neutral-400">{tab==="completed"?"Verified copies are preserved. Your library switches after final checks succeed.":tab==="progress"?"Pause stops new steps; accepted Bunny imports and encodes continue.":"Retry becomes available after the current batch finishes."}</p>
                {tab==="progress"&&active&&<div className="flex gap-2">{working&&<button type="button" disabled={busy||job.status==="switching"} onClick={()=>setPaused(!paused)} className="flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40">{paused?<Play size={15}/>:<Pause size={15}/>} {paused?"Resume":"Pause"}</button>}{job.status!=="switching"&&<button type="button" disabled={busy} onClick={()=>command("cancel")} className="rounded-lg border border-red-300/25 px-3 py-2 text-sm text-red-200 disabled:opacity-40">Cancel migration</button>}</div>}
                {tab==="failed"&&active&&<button type="button" disabled={!retryAllowed} title={retryAllowed?"Retry failed steps":"Wait for the current batch to finish"} onClick={()=>command("retry")} className="flex items-center gap-2 rounded-lg border border-fuchsia-300/40 px-3 py-2 text-sm text-fuchsia-200 disabled:cursor-not-allowed disabled:opacity-40"><RefreshCw size={15}/> {failed?"Retry failed videos":"Retry final switch"}</button>}
              </div>
              <div id="migration-video-panel" role="tabpanel" aria-labelledby={`migration-tab-${tab}`} className="mt-4 max-h-[520px] overflow-auto rounded-xl border border-white/10"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-[#15131c] text-xs text-neutral-400"><tr><th className="px-4 py-3">Video</th><th className="px-4 py-3">Source</th><th className="px-4 py-3">Status</th></tr></thead><tbody className="divide-y divide-white/10">{filteredItems.map((item) => <tr key={item.oldId}><td className="max-w-sm px-4 py-4"><p className="break-words font-medium">{item.title}</p>{item.lastError && <p className="mt-2 text-xs leading-5 text-amber-200">{item.lastError}</p>}</td><td className="px-4 py-4 text-xs text-neutral-400">{item.sourceKind || "—"}</td><td className="px-4 py-4"><span className={`flex items-center gap-2 whitespace-nowrap text-xs ${item.status === "ready" ? "text-emerald-300" : item.status === "error" ? "text-amber-200" : "text-neutral-400"}`}>{item.status === "ready" ? <CheckCircle2 size={15} /> : item.status === "error" ? <XCircle size={15} /> : <Loader2 size={15} className={["encoding", "locating"].includes(item.status) ? "animate-spin" : ""} />}{labels[item.status] || item.status}</span></td></tr>)}{!filteredItems.length&&<tr><td colSpan={3} className="px-4 py-10 text-center text-sm text-neutral-400">{tab==="failed"?"No failed videos. Any final-switch issue is shown above.":tab==="progress"?"No videos in progress.":"Completed videos will appear here."}</td></tr>}</tbody></table></div></>}
          </section>}
          {notice && <p role="alert" className="mt-6 rounded-xl border border-amber-400/20 p-4 text-sm text-amber-200">{notice}</p>}
        </>}
      </div>
    </main>
  );
}
