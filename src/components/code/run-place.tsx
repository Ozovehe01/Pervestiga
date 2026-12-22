"use client";
// "Where it runs": automatic, the server, or one of its GPUs, and the longest the run may take; with
// what the server would give this code and what it costs, before anything runs. The choice is written
// at the top of the cell, so it stays with the code and the Assistant sees it too.
import { useEffect, useRef, useState } from "react";
import { PLACE_GPUS, PLACE_MINUTES, readPlace, writePlace, type Place } from "@/lib/run/place";
import { supportedOnGpu } from "@/lib/run/server-languages";
import type { RunPlan } from "@/lib/server/run-plan";
import { cn } from "@/lib/ui/format";
import { Button, Segmented, TextButton } from "../ui";

export function RunPlaceDialog({ language, code, onDevice, onChange, onClose }: { language: string; code: string; /** The browser runs this language. */ onDevice: boolean; onChange: (code: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [place, setPlace] = useState<Place>(() => readPlace(language, code));
  const [plan, setPlan] = useState<RunPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const next = JSON.stringify(place) === JSON.stringify(readPlace(language, code)) ? code : writePlace(language, code, place);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    if (!next.trim()) return;
    const stop = new AbortController();
    setPlan(null);
    setPlanError(null);
    fetch("/api/runs/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ language, code: next }), signal: stop.signal })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as RunPlan & { error?: string };
        if (r.ok) setPlan(body);
        else setPlanError(body.error ?? "Couldn’t work out what this run would use.");
      })
      .catch(() => !stop.signal.aborted && setPlanError("Couldn’t work out what this run would use. Check your connection."));
    return () => stop.abort();
  }, [language, next]);

  const choices: { kind: Place["kind"]; label: string; text: string }[] = [
    { kind: "auto", label: "Automatic", text: onDevice ? "In your browser when it can, which is free and starts at once. On the server when the code needs more." : "On the server, with a GPU when the code needs one." },
    ...(onDevice || supportedOnGpu(language) ? [{ kind: "server" as const, label: "Server", text: "More memory, and it keeps going when you close the page. Free." }] : []),
    ...(supportedOnGpu(language) ? [{ kind: "gpu" as const, label: "Server with a GPU", text: "For training neural networks and running large models." }] : []),
  ];
  const minutes = place.minutes ?? 60;
  return (
    <dialog ref={dialog} aria-labelledby="run-place-title" onClose={onClose} onClick={(e) => e.target === dialog.current && dialog.current.close()} className="m-auto max-h-[85dvh] w-[min(30rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-bg p-0 text-fg shadow-float backdrop:bg-black/60 open:flex">
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <h2 id="run-place-title" className="font-display text-[22px] leading-tight">Where it runs</h2>
        <div role="radiogroup" aria-labelledby="run-place-title" className="mt-3 space-y-2">
          {choices.map((c) => (
            <button key={c.kind} type="button" role="radio" aria-checked={place.kind === c.kind} onClick={() => setPlace((p) => ({ ...p, kind: c.kind, gpu: c.kind === "gpu" ? (p.gpu ?? PLACE_GPUS[0]!.id) : null }))} className={cn("block w-full rounded-lg border px-4 py-3 text-left", place.kind === c.kind ? "border-fg" : "border-line hover:bg-tint/50")}>
              <span className="block text-sm font-medium">{c.label}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-muted">{c.text}</span>
            </button>
          ))}
        </div>
        {place.kind === "gpu" && (
          <div className="mt-4">
            <Segmented label="GPU" value={place.gpu} options={[...PLACE_GPUS.map((g) => ({ value: g.id as string | null, label: g.id, name: g.label })), ...(place.gpu && !PLACE_GPUS.some((g) => g.id === place.gpu) ? [{ value: place.gpu as string | null, label: place.gpu }] : [])]} onChange={(gpu) => setPlace((p) => ({ ...p, gpu }))} />
            <p className="mt-1.5 text-[13px] text-muted">{PLACE_GPUS.find((g) => g.id === place.gpu)?.for ?? ""}</p>
          </div>
        )}
        <p className="mt-4 text-xs text-muted">Longest it may run on the server</p>
        <Segmented className="mt-1.5" label="Longest it may run" value={minutes} options={[...new Set([...PLACE_MINUTES, minutes])].sort((a, b) => a - b).map((m) => ({ value: m, label: m % 60 ? `${m} min` : `${m / 60} h` }))} onChange={(m) => setPlace((p) => ({ ...p, minutes: m }))} />
        {code.trim() && (
          <div aria-live="polite" className="mt-4 min-h-[5.5rem] rounded-lg bg-tint/60 px-4 py-3 text-[13px] leading-relaxed">
            {plan ? (
              <>
                <p className="font-medium">{place.kind === "auto" && onDevice ? `If it goes to the server: ${plan.machine}` : plan.machine}</p>
                {plan.why && <p className="text-muted">{plan.why}</p>}
                <p className="text-muted">{plan.time}</p>
                <p className={plan.ok ? "text-muted" : "text-fail"}>{plan.cost}</p>
              </>
            ) : (
              <p className="text-muted">{planError ?? "Checking what this run would use…"}</p>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2">
        <TextButton onClick={() => dialog.current?.close()} className="px-3">Cancel</TextButton>
        <Button size="sm" onClick={() => { if (next !== code) onChange(next); dialog.current?.close(); }}>Done</Button>
      </div>
    </dialog>
  );
}
