"use client";
// Account → Your notes: everything kept here as one zip (lib/data/everything.ts), made in the browser.
import { useEffect, useState } from "react";
import { listEverything, takeEverything } from "@/lib/data/everything";
import { saveBlob } from "@/lib/files/save-file";
import { userMessage } from "@/lib/ui/user-message";
import { Button, IconDownload, Notice } from "../ui";

type Kept = Awaited<ReturnType<typeof listEverything>>;

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export function TakeNotes() {
  const [kept, setKept] = useState<Kept | null>(null);
  const [at, setAt] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState<string[] | null>(null);

  useEffect(() => {
    let gone = false;
    listEverything()
      .then((k) => !gone && setKept(k))
      .catch((e) => !gone && setError(userMessage(e)));
    return () => void (gone = true);
  }, []);

  // Closing the page would lose a download that is still being put together.
  useEffect(() => {
    if (!at) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [at]);

  async function take() {
    setError(null);
    setLost(null);
    setAt({ done: 0, of: 1 });
    try {
      const now = await listEverything();
      setKept(now);
      const made = await takeEverything(now, (done, of) => setAt({ done, of }));
      saveBlob("Pervestiga.zip", made.zip);
      setLost(made.lost);
    } catch (e) {
      setError(userMessage(e, "download"));
    } finally {
      setAt(null);
    }
  }

  const empty = kept !== null && kept.notes.length + kept.data.length === 0;
  const what = kept && [kept.notes.length > 0 && count(kept.notes.length, "note", "notes"), kept.data.length > 0 && count(kept.data.length, "data file", "data files")].filter(Boolean).join(" and ");
  return (
    <>
      <p>{kept === null ? (error ? "Your notes couldn’t be listed." : "Looking…") : empty ? "No notes are kept here." : `${what} in one zip, a folder for each note: its text, code, results and a Jupyter notebook.`}</p>
      {!empty && (
        <Button onClick={() => void take()} loading={at !== null} disabled={kept === null && !error} className="w-full sm:w-auto">
          {!at && <IconDownload className="size-[18px]" />}
          {at ? `Preparing ${at.done} of ${at.of}` : "Download all my notes"}
        </Button>
      )}
      {error && <Notice>{error}</Notice>}
      {lost && (
        <Notice tone="info">
          {lost.length === 0 ? "Downloaded. Check that Pervestiga.zip opens before you delete anything." : `Downloaded, without ${count(lost.length, "file that is", "files that are")} no longer stored: ${lost.slice(0, 5).join(", ")}${lost.length > 5 ? "…" : ""}`}
        </Notice>
      )}
    </>
  );
}
