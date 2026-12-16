"use client";
// Settings → AI → OpenRouter: one-click OAuth PKCE so users can run GLM 5.3 for free (0 Pervestiga
// credits) and automatically fall back to it whenever their monthly/daily credits run out or Claude
// is temporarily unavailable.
import { useEffect, useState } from "react";
import { disconnectOpenRouter, openRouterKeyStatus, type OpenRouterKeyStatus } from "@/lib/account/auth";
import { userMessage } from "@/lib/ui/user-message";
import { Button, TextButton } from "../ui";
import { ConnectionRow, Steps } from "./connection-row";
import { connectOpenRouter, takeOpenRouterReturn } from "@/lib/web/openrouter-return";


export function OpenRouterKey() {
  const [status, setStatus] = useState<OpenRouterKeyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = () =>
    openRouterKeyStatus().then((s) => {
      if (s) setStatus(s);
    });

  useEffect(() => {
    void load();
    const back = takeOpenRouterReturn();
    if (back) setMessage(back.message);
    if (back?.scrollY) window.scrollTo({ top: back.scrollY });
  }, []);

  const connected = Boolean(status?.connected);
  return (
    <ConnectionRow
      id="openrouter"
      name="OpenRouter (GLM 5.3 Free)"
      status={connected ? "Connected" : "Not connected"}
      action={
        connected ? (
          <TextButton
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const { error } = await disconnectOpenRouter();
              setBusy(false);
              if (error) return setMessage(error.code === "notice" ? error.message : userMessage(error));
              setMessage("OpenRouter disconnected.");
              await load();
            }}
          >
            Disconnect
          </TextButton>
        ) : (
          <Button size="sm" onClick={() => connectOpenRouter()}>
            Connect
          </Button>
        )
      }
      description="Optional free backup and model choice (GLM 5.3). Uses zero Pervestiga credits and kicks in automatically if your credits run out or Claude is down."
      message={message}
      details={
        <>
          <Steps
            steps={[
              "OpenRouter opens. Sign in (free account, no credit card needed for free models).",
              <>
                Tap <span className="text-fg">Authorize</span>. OpenRouter creates a dedicated key you can revoke any time.
              </>,
              "You come back here connected. Pick GLM 5.3 any time, or keep Sonnet/Haiku with automatic free fallback.",
            ]}
          />
          <p>Free requests use GLM 5.3 first (with Nemotron 3 Ultra / Super VL and OpenRouter’s free router as automatic backup if busy).</p>
          {connected && status?.manageUrl && (
            <a href={status.manageUrl} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center underline underline-offset-4">
              Manage key on OpenRouter
            </a>
          )}
        </>
      }
    />
  );
}
