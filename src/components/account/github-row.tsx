"use client";
// Settings → GitHub: the connection, and the repositories Pervestiga may save to.
import { useEffect, useState } from "react";
import { github } from "@/lib/github-client";
import { ChooseRepositories, ConnectGitHub, useGitHub } from "../notes/github";
import { Arc, TextButton } from "../ui";
import { ConnectionRow, Steps } from "./connection-row";

/** What ?github= says when the user comes back from GitHub. */
const RESULT: Record<string, string> = {
  connected: "GitHub connected.",
  cancelled: "Nothing was connected.",
  failed: "Couldn’t finish connecting. Try again.",
  expired: "That sign-in took too long or finished in another browser. Connect again, in this browser.",
  unavailable: "Connecting with one tap isn’t available right now. Use a token instead.",
};

export function GitHubRow() {
  const { status, problem, did } = useGitHub();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setMessage(RESULT[new URLSearchParams(window.location.search).get("github") ?? ""] ?? ""), []);
  const act = async (work: Promise<Awaited<ReturnType<typeof github.status>>>, done: string) => {
    setBusy(true);
    if (await did(work)) setMessage(done);
    setBusy(false);
  };
  return (
    <ConnectionRow
      id="github"
      name="GitHub"
      status={!status ? (problem ? "Not reachable" : "…") : status.connected ? `Connected as @${status.login}` : "Not connected"}
      action={!status ? !problem && <Arc className="size-4" /> : status.connected && <TextButton disabled={busy} onClick={() => void act(github.disconnect(), "GitHub disconnected. What you saved there stays.")}>Disconnect</TextButton>}
      description="Save a workspace folder to your GitHub, or open a repository and work on it."
      message={problem ?? message}
      details={
        <>
          {status && !status.connected && <ConnectGitHub status={status} did={did} next="/settings" />}
          {status && <ChooseRepositories page={status.choose} />}
          {!!status?.repos.length && (
            <ul aria-label="Repositories Pervestiga may save to" className="divide-y divide-line">
              {status.repos.map((r) => (
                <li key={r} className="flex min-h-11 items-center gap-4">
                  <a href={`https://github.com/${r}`} target="_blank" rel="noreferrer noopener" className="min-w-0 flex-1 truncate font-mono text-fg">
                    {r}
                  </a>
                  <TextButton disabled={busy} onClick={() => void act(github.disallow(r), `Pervestiga can’t save to ${r} any more.`)}>
                    Stop saving here
                  </TextButton>
                </li>
              ))}
            </ul>
          )}
          <Steps
            steps={[
              "Connect once. The key is kept encrypted on our server and never goes into the terminal.",
              "The Assistant saves only to the repositories you say yes to. What you run in the terminal may save wherever your account may.",
              "A save adds to what is on GitHub and never writes over it. Passwords and key files are left out.",
            ]}
          />
        </>
      }
    />
  );
}
