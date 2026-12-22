"use client";
// Asked before a run that costs the user money (on their own Hugging Face account): what it costs, in
// the server's words, and a yes or no. Closing it any way but the button is a no.
import { useEffect, useRef } from "react";
import { Button, TextButton } from "../ui";

export function SpendDialog({ text, onAnswer }: { text: string; onAnswer: (yes: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const yes = useRef(false);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} aria-labelledby="spend-title" onClose={() => onAnswer(yes.current)} onClick={(e) => e.target === dialog.current && dialog.current.close()} className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line bg-bg p-5 text-fg shadow-float backdrop:bg-black/60">
      <h2 id="spend-title" className="font-display text-[22px] leading-tight">Run on your account?</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
      <div className="mt-5 flex items-center justify-end gap-2">
        <TextButton onClick={() => dialog.current?.close()} className="px-3">Cancel</TextButton>
        <Button size="sm" onClick={() => { yes.current = true; dialog.current?.close(); }}>Run it</Button>
      </div>
    </dialog>
  );
}
