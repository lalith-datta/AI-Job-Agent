"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, XCircle, Info, X } from "lucide-react";

type ToastType = "success" | "error" | "info";

interface Toast {
  id: number;
  message: string;
  type: ToastType;
}

interface ToastApi {
  push: (message: string, type?: ToastType) => void;
}

const Ctx = createContext<ToastApi | null>(null);

let counter = 0;
const DURATION_MS = 4000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message: string, type: ToastType = "info") => {
      const id = ++counter;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => dismiss(id), DURATION_MS);
    },
    [dismiss],
  );

  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 pointer-events-none max-w-[calc(100vw-2rem)]"
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <ToastItem key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const Icon =
    toast.type === "success" ? CheckCircle2 : toast.type === "error" ? XCircle : Info;
  const style =
    toast.type === "success"
      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
      : toast.type === "error"
        ? "bg-red-50 border-red-200 text-red-800"
        : "bg-white border-slate-200 text-slate-800";
  return (
    <motion.div
      role="status"
      layout
      initial={{ x: 24, opacity: 0, scale: 0.96 }}
      animate={{ x: 0, opacity: 1, scale: 1 }}
      exit={{ x: 24, opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={`pointer-events-auto rounded-lg border shadow-md px-3 py-2 flex items-start gap-2 w-80 max-w-full ${style}`}
    >
      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
      <span className="text-sm flex-1 leading-snug">{toast.message}</span>
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </motion.div>
  );
}

/**
 * Push a toast. Safe to call from anywhere — returns a no-op if the provider
 * isn't mounted (so server-rendered code paths don't blow up).
 */
export function useToast(): (message: string, type?: ToastType) => void {
  const ctx = useContext(Ctx);
  return ctx?.push ?? (() => {});
}
