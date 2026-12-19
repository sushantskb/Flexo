import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";

const draftStops = new Map<symbol, { scope: string; stop: () => Promise<void> }>();
export async function stopDraftScope(scope: string) {
  await Promise.all([...draftStops.values()].filter(item => item.scope === scope || item.scope.startsWith(`${scope}:`)).map(item => item.stop()));
}

const checkpoints = new Map<symbol, { scope: string; flush: () => Promise<unknown> }>();
export function registerDraftCheckpoint(scope: string, flush: () => Promise<unknown>) {
  const key = Symbol(scope); checkpoints.set(key, { scope, flush });
  return () => { checkpoints.delete(key); };
}
export async function flushDraftScope(scope: string) {
  for (const checkpoint of [...checkpoints.values()]) {
    if (checkpoint.scope === scope || checkpoint.scope.startsWith(`${scope}:`)) await checkpoint.flush();
  }
}

type Receipt = { revision: number; generation: string | null };
export function useServerDraft<T extends object>(scope: string | null, value: T, restore: (value: T) => void) {
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Loading server draft…");
  const [error, setError] = useState("");
  const current = useRef(value); current.current = value;
  const restoreRef = useRef(restore); restoreRef.current = restore;
  const receipt = useRef<Receipt>({ revision: 0, generation: null });
  const saved = useRef("");
  const stopped = useRef(false);
  const hasServerDraft = useRef(false);
  const conflict = useRef(false);
  const serial = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!scope) return;
    const key = Symbol(scope);
    draftStops.set(key, { scope, stop: async () => { stopped.current = true; await serial.current.catch(() => {}); } });
    return () => { draftStops.delete(key); };
  }, [scope]);
  const endpoint = scope ? `/api/admin/drafts?scope=${encodeURIComponent(scope)}` : null;
  const scopeRef = useRef(endpoint); scopeRef.current = endpoint;

  useEffect(() => {
    setReady(false); setError(""); stopped.current = false; conflict.current = false;
    if (!endpoint) return;
    let cancelled = false;
    axios.get(endpoint).then(async ({ data }) => {
      if (cancelled) return;
      // Import the old local draft once, only when no server draft exists.
      // Subsequent writes and recovery use the server exclusively.
      const legacyKey = scope === "series:new" ? "flexo-admin-series-draft" : scope === "movie:new" ? "flexo-admin-movie-draft" : null;
      if (!data.data && data.revision === 0 && legacyKey) {
        const legacyText = window.localStorage.getItem(legacyKey);
        if (legacyText) {
          let legacy;
          try { legacy = JSON.parse(legacyText); } catch { legacy = null; }
          if (legacy && typeof legacy === "object") {
            const { seasons: legacySeasons, ...legacyForm } = legacy;
            const imported = scope === "series:new" ? { form: legacyForm, seasons: legacySeasons || [], activeTab: "manual" } : legacy;
            const response = await axios.put(endpoint, { data: imported, revision: 0 });
            if (cancelled) return;
            data = { ...response.data, data: imported };
            window.localStorage.removeItem(legacyKey);
          }
        }
      }
      hasServerDraft.current = !!data.data;
      receipt.current = { revision: data.revision, generation: data.generation };
      if (data.data) { saved.current = JSON.stringify(data.data); restoreRef.current(data.data); }
      else saved.current = JSON.stringify(current.current);
      setReady(true); setStatus(data.data ? "Draft saved on server" : "Ready to edit");
    }).catch((err) => { if (!cancelled) { setError(err.response?.data?.message || "Could not load the server draft. Reload before editing."); setStatus("Draft unavailable"); } });
    return () => { cancelled = true; };
  }, [endpoint]);

  const flush = useCallback(async (override?: T): Promise<Receipt> => {
    if (!endpoint || !ready || stopped.current) throw new Error("Wait for the server draft to load.");
    if (conflict.current) throw new Error("This draft changed in another tab. Reload before continuing.");
    if (override) current.current = override;
    const target = endpoint;
    const next = async () => {
      if (scopeRef.current !== target || stopped.current) return receipt.current;
      const snapshot = JSON.stringify(current.current);
      if (snapshot === saved.current && receipt.current.generation) return receipt.current;
      setStatus("Saving draft…");
      try {
        const { data } = await axios.put(target, { data: JSON.parse(snapshot), revision: receipt.current.revision });
        if (scopeRef.current === target) { receipt.current = data; saved.current = snapshot; hasServerDraft.current = true; setError(""); setStatus("Draft saved on server"); }
        return data as Receipt;
      } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 409) conflict.current = true;
        const message = axios.isAxiosError(err) ? err.response?.data?.message || "Server draft could not be saved. Retry before leaving." : "Server draft could not be saved.";
        setError(message); setStatus("Draft not saved"); throw new Error(message);
      }
    };
    const promise = serial.current.catch(() => {}).then(next);
    serial.current = promise;
    return promise;
  }, [endpoint, ready]);

  useEffect(() => {
    if (!scope) return;
    return registerDraftCheckpoint(scope, () => flush());
  }, [scope, flush]);

  const snapshot = JSON.stringify(value);
  useEffect(() => {
    if (!ready || stopped.current || snapshot === saved.current) return;
    setStatus("Unsaved changes…");
    const timer = setTimeout(() => { void flush().catch(() => {}); }, 800);
    return () => clearTimeout(timer);
  }, [snapshot, ready, flush]);
  useEffect(() => {
    if (!ready) return;
    // Continuous upload progress cannot postpone a checkpoint indefinitely.
    const timer = setInterval(() => {
      if (!stopped.current && !conflict.current && JSON.stringify(current.current) !== saved.current) void flush().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [ready, flush]);
  useEffect(() => {
    if (!ready || !endpoint) return;
    const checkpoint = () => {
      if (stopped.current || conflict.current || JSON.stringify(current.current) === saved.current) return;
      void fetch(endpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: current.current, revision: receipt.current.revision }), keepalive: true }).catch(() => {});
    };
    const visibility = () => { if (document.visibilityState === "hidden") void flush().catch(() => {}); };
    window.addEventListener("pagehide", checkpoint);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", checkpoint); document.removeEventListener("visibilitychange", visibility);
      if (!stopped.current && !conflict.current) {
        const snapshot = JSON.stringify(current.current);
        // A normal in-app navigation can finish its final save without relying
        // on a browser cache or on the unload-time keepalive size limit.
        if (snapshot !== saved.current) {
          serial.current = serial.current.catch(() => {}).then(async () => {
            if (stopped.current || conflict.current || snapshot === saved.current) return;
            const { data } = await axios.put(endpoint, { data: JSON.parse(snapshot), revision: receipt.current.revision });
            receipt.current = data; saved.current = snapshot;
          }).catch(() => {});
        }
      }
    };
  }, [ready, endpoint, flush]);

  const clear = useCallback(async (next?: T) => {
    stopped.current = true;
    await serial.current.catch(() => {});
    if (endpoint) await axios.delete(endpoint, { data: { revision: receipt.current.revision, generation: receipt.current.generation } });
    receipt.current = { revision: 0, generation: null };
    if (next) { current.current = next; restoreRef.current(next); }
    saved.current = JSON.stringify(current.current); hasServerDraft.current = false; stopped.current = false; setStatus("Ready to edit");
  }, [endpoint]);
  const syncPublished = useCallback((next: T) => {
    if (!ready || stopped.current || conflict.current || hasServerDraft.current || JSON.stringify(current.current) !== saved.current) return;
    const snapshot = JSON.stringify(next);
    if (snapshot === saved.current) return;
    current.current = next; saved.current = snapshot; restoreRef.current(next);
  }, [ready]);

  const acceptSaved = useCallback(async (next: T) => {
    if (!endpoint) return;
    stopped.current = true;
    await serial.current.catch(() => {});
    const response = await axios.get(endpoint).catch((error) => { stopped.current = false; throw error; });
    const { data } = response;
    if (data.data) {
      // Another tab created a newer draft while this save completed.
      receipt.current = { revision: data.revision, generation: data.generation };
      current.current = data.data; saved.current = JSON.stringify(data.data);
      hasServerDraft.current = true; restoreRef.current(data.data);
    } else {
      receipt.current = { revision: data.revision, generation: data.generation };
      current.current = next; saved.current = JSON.stringify(next);
      hasServerDraft.current = false; restoreRef.current(next);
    }
    conflict.current = false; stopped.current = false; setError(""); setStatus(hasServerDraft.current ? "Draft saved on server" : "All changes saved");
  }, [endpoint]);

  return { ready, status, error, flush, clear, syncPublished, acceptSaved, stop: () => { stopped.current = true; } };
}
