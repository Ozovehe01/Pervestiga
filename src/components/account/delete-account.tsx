"use client";
// Settings → Delete account: a native <dialog> that names what goes, asks for the username typed
// out (so it can't happen by a slip), then calls DELETE /api/account and signs out.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "@/lib/account/auth";
import { userMessage } from "@/lib/ui/user-message";
import { FIELD, Notice, TextButton } from "../ui";

export function DeleteAccount({ username }: { username: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().replace(/^@/, "").toLowerCase() === username.toLowerCase() && username !== "";

  function open() {
    setTyped("");
    setError(null);
    dialog.current?.showModal();
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: typed }) });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw Object.assign(new Error(body.error ?? "Couldn't delete the account"), { status: res.status });
      }
      await signOut().catch(() => {});
      router.replace("/login?deleted=1");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : userMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
        <div className="min-w-0">
          <p>Delete account</p>
          <p className="text-sm text-muted">Your notes, data, models and account, for good.</p>
        </div>
        <button
          type="button"
          onClick={open}
          className="inline-flex min-h-10 items-center rounded-full border border-fail/40 px-4 text-sm text-fail transition-colors hover:bg-fail/10"
        >
          Delete account
        </button>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby="delete-title"
        onClick={(e) => e.target === dialog.current && !busy && dialog.current.close()}
        onCancel={(e) => busy && e.preventDefault()}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-line bg-bg p-0 text-fg shadow-float backdrop:bg-black/60"
      >
        <form
          className="p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (matches && !busy) void remove();
          }}
        >
          <h2 id="delete-title" className="font-display text-2xl font-medium tracking-[-0.01em]">Delete your account?</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">
            This deletes, for good and right away: every note and project, their code and outputs, your Data library, your lab models and files, Assistant history and memory, shared links, and your sign-in. It can&apos;t be undone. To keep a copy, use Export on your notes first.
          </p>
          <label htmlFor="delete-confirm" className="mt-5 block text-sm">
            Type <span className="font-mono text-fg">{username}</span> to confirm
          </label>
          <input
            id="delete-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={busy}
            className={`${FIELD} mt-2 font-mono`}
          />
          {error && (
            <div className="mt-3">
              <Notice tone="error">{error}</Notice>
            </div>
          )}
          <div className="mt-6 flex items-center justify-end gap-4">
            <TextButton onClick={() => dialog.current?.close()} disabled={busy}>
              Cancel
            </TextButton>
            <button
              type="submit"
              disabled={!matches || busy}
              aria-busy={busy || undefined}
              className="inline-flex min-h-11 items-center rounded-full bg-fail px-5 text-sm font-medium text-white transition-opacity disabled:opacity-40"
            >
              {busy ? "Deleting…" : "Delete account"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
