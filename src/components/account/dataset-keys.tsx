"use client";
// Settings → Connections → Hugging Face: for gated and private Hugging Face models and datasets in
// server runs. One tap opens huggingface.co; the user signs in and taps Allow; they come back
// connected. Pervestiga receives a token (sealed on our server, never shown) that server runs get as
// HF_TOKEN: it reads what their account can, and can create model repos and write only to those Pervestiga
// created (Push to Hugging Face on the Models page). Under it, apart from that: letting Pervestiga start
// runs on their own Hugging Face account, which they pay for. Pasting a token by hand is still there, under "How it works".
import { useEffect, useState } from "react";
import { datasetKeyStatus, disallowOwnRuns, saveHfToken, setDatasetKeys, type DatasetKeyStatus } from "@/lib/account/auth";
import { userMessage } from "@/lib/ui/user-message";
import { Button, ButtonLink, FIELD, TextButton } from "../ui";
import { ConnectionRow, Steps } from "./connection-row";

/** What ?hf= says when the user comes back from Hugging Face. */
const RESULT: Record<string, string> = {
  connected: "Hugging Face connected. Server runs can now download the gated and private models and datasets your account can open.",
  jobs: "Allowed. Choose Your Hugging Face account under Where it runs, in a cell’s menu.",
  cancelled: "Nothing was connected.",
  failed: "Couldn’t finish connecting. Try again.",
  expired: "That sign-in took too long or finished in another browser. Tap Connect Hugging Face again, in this browser.",
  unavailable: "Connecting isn’t available right now. Try again later.",
};

/** Said when Hugging Face no longer accepts the connection (the access was removed on huggingface.co). */
const REMOVED = "Pervestiga’s access was removed on Hugging Face, so it’s disconnected here too. Connect again to use gated and private models.";

export function DatasetKeys({ next = "/settings" }: { next?: string }) {
  const [status, setStatus] = useState<DatasetKeyStatus | null>(null);
  const [hf, setHf] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = () =>
    datasetKeyStatus().then((s) => {
      if (!s) return;
      setStatus(s);
      if (s.hfRemoved) setMessage(REMOVED);
    });
  useEffect(() => {
    void load();
    const result = new URLSearchParams(window.location.search).get("hf");
    if (result && RESULT[result]) setMessage(RESULT[result]);
  }, []);

  async function finish(error: { message: string; code?: string } | null, done: string) {
    setBusy(false);
    if (error) return setMessage(error.code === "notice" ? error.message : userMessage(error));
    setHf("");
    setMessage(done);
    await load();
  }

  const connected = Boolean(status?.hf);
  return (
    <>
    <ConnectionRow
      id="hugging-face"
      name="Hugging Face"
      status={!connected ? "Not connected" : status?.hfUser ? `Connected as @${status.hfUser}` : status?.hfBy === "token" ? "Connected with a token" : "Connected"}
      action={
        connected ? (
          <TextButton
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await finish((await setDatasetKeys({ hf_token: "" })).error, "Hugging Face disconnected.");
            }}
          >
            Disconnect
          </TextButton>
        ) : (
          <ButtonLink href={`/api/hf/connect?next=${encodeURIComponent(next)}`} prefetch={false} size="sm">
            Connect
          </ButtonLink>
        )
      }
      description="For gated and private models and datasets in server runs (Llama, Gemma and others). Public models need nothing."
      message={message}
      details={
        <>
          <Steps
            steps={[
              "Hugging Face opens. Sign in (free).",
              <>
                Tap <span className="text-fg">Allow</span>. Pervestiga can read your models and datasets; it can’t change anything on your account.
              </>,
              "You come back here, connected. Server runs get it as HF_TOKEN.",
            ]}
          />
          <p>For a gated model, also accept its terms once on its Hugging Face page.</p>
          {connected && status?.hfBy !== "token" && (
            <a href="https://huggingface.co/settings/connected-applications" target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center underline underline-offset-4">
              Manage on Hugging Face
            </a>
          )}
          {!connected && (
            <div className="pt-2">
              <p>
                Or paste a Read token from{" "}
                <a href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                  huggingface.co → Settings → Access Tokens
                </a>{" "}
                (starts with hf_):
              </p>
              <div className="mt-2 flex gap-2">
                <input aria-label="Hugging Face token" placeholder="hf_…" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={hf} onChange={(e) => setHf(e.target.value)} className={`${FIELD} h-11`} />
                <Button
                  size="sm"
                  variant="neutral"
                  disabled={busy || hf.trim() === ""}
                  onClick={async () => {
                    setBusy(true);
                    setMessage("");
                    await finish((await saveHfToken(hf)).error, "Hugging Face token saved.");
                  }}
                >
                  Save
                </Button>
              </div>
            </div>
          )}
        </>
      }
    />
    <ConnectionRow
      id="hugging-face-runs"
      name="Runs on your own account"
      status={status?.hfJobs ? `Allowed on @${status.hfJobs}` : "Not allowed"}
      action={
        status?.hfJobs ? (
          <TextButton
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await finish((await disallowOwnRuns()).error, "Pervestiga can’t start runs on your account any more. One already going there goes on until its time limit; you can stop it at huggingface.co/settings/jobs.");
            }}
          >
            Stop allowing
          </TextButton>
        ) : (
          <ButtonLink href={`/api/hf/connect?for=jobs&next=${encodeURIComponent(next)}`} prefetch={false} size="sm" variant="neutral">
            Allow
          </ButtonLink>
        )
      }
      description="Python cells can use Hugging Face’s machines, billed to you by Hugging Face. They don’t count as your GPU runs here."
      details={
        <>
          <Steps
            steps={[
              "Add credit to your Hugging Face account, at huggingface.co/settings/billing.",
              <>
                Tap <span className="text-fg">Allow</span> here, then on Hugging Face. This is separate from the connection above: code you run never gets it.
              </>,
              "In a cell’s menu, open Where it runs and pick Your Hugging Face account. You see the price first.",
            ]}
          />
          <p>You’re asked before a run costs more than you agreed to. The Assistant can’t start these runs. /lab storage isn’t available there, and files a run leaves on the machine are deleted when it ends.</p>
          <a href="https://huggingface.co/settings/jobs" target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center underline underline-offset-4">
            See your runs on Hugging Face
          </a>
        </>
      }
    />
    </>
  );
}
