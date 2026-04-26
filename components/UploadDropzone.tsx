"use client";

import { useCallback, useRef, useState } from "react";
import { UploadCloud, Loader2, CheckCircle2, XCircle } from "lucide-react";

interface IngestResult {
  created: number;
  skipped: number;
  errors: { name: string; error: string }[];
  duplicates?: import("./DuplicatesModal").DuplicatePair[];
}

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB cap per file

export function UploadDropzone({ onComplete }: { onComplete?: (r: IngestResult) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<IngestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = useCallback(
    async (files: FileList | File[]) => {
      setBusy(true);
      setError(null);
      setResult(null);
      try {
        const fd = new FormData();
        const skippedTooLarge: string[] = [];
        for (const f of Array.from(files)) {
          if (f.size > MAX_FILE_BYTES) {
            skippedTooLarge.push(`${f.name} (${(f.size / 1024 / 1024).toFixed(1)}MB)`);
            continue;
          }
          fd.append("files", f);
        }
        if (!fd.has("files")) {
          throw new Error(
            skippedTooLarge.length
              ? `All files exceed the 20MB cap: ${skippedTooLarge.join(", ")}`
              : "No files selected",
          );
        }
        const res = await fetch("/api/candidates/upload", { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Upload failed");
        if (skippedTooLarge.length) {
          json.errors = [
            ...(json.errors ?? []),
            ...skippedTooLarge.map((n) => ({ name: n, error: "Skipped — exceeds 20MB cap" })),
          ];
        }
        setResult(json);
        onComplete?.(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unknown error");
      } finally {
        setBusy(false);
      }
    },
    [onComplete],
  );

  return (
    <div>
      <button
        type="button"
        onClick={() => !busy && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
        }}
        disabled={busy}
        className={`w-full border border-dashed rounded-xl p-10 text-center transition-colors cursor-pointer ${
          drag
            ? "border-slate-900 bg-slate-50"
            : "border-slate-300 hover:border-slate-400 hover:bg-slate-50"
        } ${busy ? "opacity-60 cursor-not-allowed" : ""}`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.csv,.json,.ndjson,.zip"
          className="hidden"
          onChange={(e) => e.target.files && upload(e.target.files)}
        />
        {busy ? (
          <div className="flex items-center justify-center gap-2 text-slate-700">
            <Loader2 className="w-4 h-4 animate-spin" /> Parsing &amp; embedding…
          </div>
        ) : (
          <>
            <UploadCloud className="w-9 h-9 mx-auto mb-3 text-slate-400" />
            <div className="text-slate-900 font-medium">
              Drop PDFs, CSV, JSON or a ZIP
            </div>
            <div className="text-xs text-slate-500 mt-1">
              We&apos;ll parse, embed and auto-match against open jobs · 20 MB max per file
            </div>
          </>
        )}
      </button>

      {result && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" />
          <div className="min-w-0">
            <div className="text-emerald-800">
              Created {result.created} · skipped {result.skipped} · errors{" "}
              {result.errors.length}
            </div>
            {result.errors.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-amber-700">
                {result.errors.map((e, i) => (
                  <li key={i} className="break-words">
                    <strong>{e.name}:</strong> {e.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm flex items-start gap-2">
          <XCircle className="w-4 h-4 mt-0.5 text-red-600 shrink-0" />
          <div className="text-red-800">{error}</div>
        </div>
      )}
    </div>
  );
}
