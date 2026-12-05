"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deskPost, type DeskAnswer } from "./deskFetch";

// Rebuild Wave 7 (C6). After every change the cockpit says what happened and
// offers Undo for 10 seconds (the server keeps the way back in audit_log).

const UNDO_MS = 10_000;

interface Toast {
  id: number;
  text: string;
  auditId: string | null;
  error: boolean;
}

const ToastContext = createContext<(answer: DeskAnswer) => void>(() => {});

export function useDeskToast() {
  return useContext(ToastContext);
}

export function DeskToastProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const show = useCallback((answer: DeskAnswer) => {
    if (timer.current) clearTimeout(timer.current);
    const id = ++seq.current;
    setToast({
      id,
      text: answer.ok ? answer.message ?? "Saved." : answer.error ?? "That did not work.",
      auditId: answer.ok ? answer.auditId ?? null : null,
      error: !answer.ok,
    });
    timer.current = setTimeout(() => setToast((t) => (t?.id === id ? null : t)), UNDO_MS);
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const undo = async () => {
    if (!toast?.auditId) return;
    setBusy(true);
    const res = await deskPost("/api/admin/desk/undo", { auditId: toast.auditId });
    setBusy(false);
    show(res.ok ? { ok: true, message: "Undone." } : res);
    router.refresh();
  };

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" role="status">
        {toast ? (
          <div className={`desk-toast${toast.error ? " error" : ""}`}>
            <p>{toast.text}</p>
            {toast.auditId ? (
              <button type="button" className="desk-btn" onClick={undo} disabled={busy}>
                Undo
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}
