"use client";

// Rebuild Wave 3, task 8. The saved ids on this device, turned into cards by
// /api/saved/cards. Shared by Saved and My day. Keeps every rule R1 set for the
// lookup:
//
//   W1.1  Ids are looked up directly and never auto-deleted. An id the
//         database does not return is "missing", shown, and removed only by
//         the visitor.
//   W7.4  A failed lookup is not "gone". The ids stay pending, the page says
//         it is offline (the browser says so) or that the site did not answer,
//         and it asks again on reconnect, on return to the tab, and on a
//         backoff timer.
//   Append-only: an id that resolved once keeps its row for the session.

import { useEffect, useRef, useState } from "react";
import { useSaves } from "@/components/saves/SavesProvider";
import { rememberSaveTitles } from "@/lib/saveTitles";
import type { SavedRow } from "@/lib/saved/rows";

const CHUNK = 100;

async function fetchRows(ids: string[]): Promise<{ rows: SavedRow[]; missing: string[] }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
  const out = { rows: [] as SavedRow[], missing: [] as string[] };
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const res = await fetch(`/api/saved/cards?ids=${chunk.join(",")}`, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error(`saved cards ${res.status}`);
    const data = (await res.json()) as { rows: SavedRow[]; missing: string[] };
    out.rows.push(...data.rows);
    out.missing.push(...data.missing);
  }
  return out;
}

export function useSavedRows() {
  const { ids, hydrated } = useSaves();
  const [rows, setRows] = useState<Map<string, SavedRow>>(() => new Map());
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const [unreachable, setUnreachable] = useState<false | "offline" | "down">(false);
  const inFlight = useRef<Set<string>>(new Set());
  const [retryTick, setRetryTick] = useState(0);
  const retryDelay = useRef(10_000);
  const requestSeq = useRef(0);
  const lastOkSeq = useRef(0);

  useEffect(() => {
    const again = () => setRetryTick((t) => t + 1);
    const onVisible = () => {
      if (document.visibilityState === "visible") again();
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (unreachable !== "down") {
      retryDelay.current = 10_000;
      return;
    }
    const t = setTimeout(() => setRetryTick((n) => n + 1), retryDelay.current);
    retryDelay.current = Math.min(retryDelay.current * 2, 120_000);
    return () => clearTimeout(t);
  }, [unreachable, retryTick]);

  useEffect(() => {
    if (!hydrated) return;
    const pending = ids.filter((id) => !answered.has(id) && !inFlight.current.has(id));
    if (pending.length === 0) return;
    const seq = ++requestSeq.current;
    for (const id of pending) inFlight.current.add(id);
    // No "cancelled" guard: rows and answered are append-only, so an answer
    // is right whenever it arrives (R1 review fix).
    fetchRows(pending)
      .then(({ rows: found }) => {
        lastOkSeq.current = Math.max(lastOkSeq.current, seq);
        if (found.length) {
          rememberSaveTitles(found.map((r) => ({ id: r.item.id, title: r.item.title })));
          setRows((prev) => {
            const next = new Map(prev);
            for (const r of found) next.set(r.item.id, r);
            return next;
          });
        }
        setUnreachable(false);
        setAnswered((prev) => {
          const next = new Set(prev);
          for (const id of pending) next.add(id);
          return next;
        });
      })
      .catch(() => {
        if (seq < lastOkSeq.current) return;
        setUnreachable(typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "down");
      })
      .finally(() => {
        for (const id of pending) inFlight.current.delete(id);
      });
  }, [hydrated, ids, answered, retryTick]);

  const pending = hydrated ? ids.filter((id) => !answered.has(id)) : [];
  const missing = ids.filter((id) => answered.has(id) && !rows.has(id));
  return {
    hydrated,
    /** Rows for the ids still saved, in save order. */
    rows: ids.map((id) => rows.get(id)).filter((r): r is SavedRow => !!r),
    missing,
    pending,
    resolving: !hydrated || pending.length > 0,
    unreachable: pending.length > 0 ? unreachable : false,
  };
}
