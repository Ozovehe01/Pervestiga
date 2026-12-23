"use client";
// GitHub in the workspace, without git's words: connect, open a repository to work on, save what was made.
// The work is a command in the shell the Assistant uses (lib/ai/github.ts), so it goes on from there.
// Shown by the Assistant's composer, in Settings, and in its answer when it asks to save.
import { createContext, useContext, useEffect, useState } from "react";
import { openCommand, repoName, repoSlug, saveCommand, type GitHubRepo, type GitHubStatus } from "@/lib/ai/github";
import { plainOutput, type Machine } from "@/lib/ai/machine";
import { github } from "@/lib/github-client";
import { Arc, Button, ButtonLink, FIELD, IconCheck, Notice, TextButton } from "../ui";

const MachineCtx = createContext<Machine | null>(null);
/** The note's machine, for a save the Assistant asked for in its answer. */
export const MachineProvider = MachineCtx.Provider;

const words = (e: unknown) => (e instanceof Error ? e.message : "That didn’t work. Try again.");

/** The connection, read once and again after a change. */
export function useGitHub() {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const did = (work: Promise<GitHubStatus>) =>
    work.then(
      (s) => (setStatus(s), setProblem(null), true),
      (e: unknown) => (setProblem(words(e)), false),
    );
  useEffect(() => void did(github.status()), []);
  return { status, problem, setProblem, did };
}

/** Connecting: one tap where it is set up, or a token pasted. */
export function ConnectGitHub({ status, did, next }: { status: GitHubStatus; did: ReturnType<typeof useGitHub>["did"]; next: string }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [pasting, setPasting] = useState(!status.signIn);
  return (
    <div className="space-y-3">
      {status.signIn && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <ButtonLink href={`/api/github/connect?next=${encodeURIComponent(next)}`} prefetch={false} size="sm">
            Connect GitHub
          </ButtonLink>
          {!pasting && <TextButton onClick={() => setPasting(true)}>Use a token instead</TextButton>}
        </div>
      )}
      {pasting && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            if (await did(github.token(token))) setToken("");
            setBusy(false);
          }}
        >
          <p className="text-sm text-muted">
            <a href="https://github.com/settings/tokens/new?scopes=repo&description=Pervestiga" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
              Make a token on GitHub
            </a>
            , with “repo” ticked, and paste it here. It is kept encrypted and never shown again.
          </p>
          <div className="mt-2 flex gap-2">
            <input aria-label="GitHub token" placeholder="ghp_…" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} className={`${FIELD} h-11`} />
            <Button type="submit" size="sm" variant="neutral" loading={busy} disabled={!token.trim()}>
              Connect
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Runs a command to its end; what it printed. */
async function toEnd(machine: Machine, command: string, onLine: (line: string) => void): Promise<{ ok: boolean; last: string }> {
  let r = await machine.ask({ op: "run", command, wait: 5 });
  let out = r.text;
  while (!r.done) {
    onLine(lastLine(out));
    r = await machine.ask({ op: "poll", job: r.job, at: r.at, wait: 5 });
    out += r.text;
  }
  return { ok: r.done.exit === 0, last: lastLine(out) };
}
const lastLine = (out: string) => plainOutput(out).trim().split("\n").at(-1)?.trim() ?? "";

/** One folder to one repository. `folder` "" is the note's own. */
export function SaveToGitHub({ hub, machine, folder, repo: asked, message, next }: { hub: ReturnType<typeof useGitHub>; machine: Machine; folder: string; repo: string; message: string; next: string }) {
  const { status, problem, setProblem, did } = hub;
  const [repo, setRepo] = useState(asked);
  const [isPrivate, setPrivate] = useState(true);
  const [doing, setDoing] = useState<string | null>(null);
  const [saved, setSaved] = useState<GitHubRepo | null>(null);
  if (saved)
    return (
      <p role="status" className="flex min-h-9 items-center gap-1.5 text-sm text-muted">
        <IconCheck aria-hidden className="size-3.5 text-ok" />
        Saved to{" "}
        <a href={saved.url} target="_blank" rel="noreferrer noopener" className="text-fg underline underline-offset-4">
          {saved.repo}
        </a>
      </p>
    );
  if (!status) return problem ? <Notice>{problem}</Notice> : <Arc className="size-4" />;
  if (!status.connected)
    return (
      <div className="space-y-2">
        <ConnectGitHub status={status} did={did} next={next} />
        {problem && <Notice onDismiss={() => setProblem(null)}>{problem}</Notice>}
      </div>
    );
  const name = repoName(repo) ?? repoName(`${status.login}/${repoSlug(repo)}`);
  const known = !!name && status.repos.includes(name.toLowerCase());
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name) return;
        setProblem(null);
        setDoing("Asking GitHub…");
        try {
          const r = await github.save(name, isPrivate);
          setDoing("Saving…");
          const { ok, last } = await toEnd(machine, saveCommand({ folder, repo: r.repo, message }), (l) => setDoing(l || "Saving…"));
          if (ok) setSaved(r);
          else setProblem(last || "It wasn’t saved. Try again.");
        } catch (err) {
          setProblem(words(err));
        }
        setDoing(null);
      }}
      className="space-y-3"
    >
      <label className="block text-sm text-muted">
        Repository
        <input value={repo} onChange={(e) => setRepo(e.target.value)} disabled={!!doing} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${FIELD} mt-1 h-11 font-mono text-sm text-fg`} />
      </label>
      {!known && (
        <label className="flex min-h-9 items-center gap-2.5 text-sm text-muted">
          <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} disabled={!!doing} className="size-4 accent-[var(--color-fg)]" />
          If it’s new, only I can see it
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" loading={!!doing} disabled={!repo.trim()}>
          Save to GitHub
        </Button>
        <span role="status" className="min-w-0 truncate text-sm text-faint">
          {doing ?? name}
        </span>
      </div>
      {!known && !doing && <p className="text-xs text-faint">The Assistant can save there from then on.</p>}
      {problem && <Notice onDismiss={() => setProblem(null)}>{problem}</Notice>}
      {problem?.includes("Choose repositories") && <ChooseRepositories page={status.choose} />}
    </form>
  );
}

/** GitHub's own page, to add or take away repositories Pervestiga may open. */
export const ChooseRepositories = ({ page }: { page: string | null }) =>
  page && (
    <a href={page} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-sm text-muted underline underline-offset-4 hover:text-fg">
      Choose repositories on GitHub
    </a>
  );

/** The user's repositories, to work on one here. */
function OpenRepository({ machine, choose, onOpened }: { machine: Machine; choose: string | null; onOpened: (repo: string) => void }) {
  const [repos, setRepos] = useState<string[] | null>(null);
  const [q, setQ] = useState("");
  const [doing, setDoing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const read = () => void github.repos().then(setRepos, () => setRepos((r) => r ?? []));
    read();
    // Back from picking them on GitHub.
    const back = () => void (choose && document.visibilityState === "visible" && read());
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [choose]);
  const typed = repoName(q);
  const shown = (repos ?? []).filter((r) => r.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6);
  async function open(repo: string) {
    setDoing(repo);
    setProblem(null);
    try {
      const { ok, last } = await toEnd(machine, openCommand(repo), () => {});
      if (ok) return onOpened(repo);
      setProblem(last || "It wasn’t opened. Try again.");
    } catch (e) {
      setProblem(words(e));
    }
    setDoing(null);
  }
  return (
    <div>
      <input aria-label="Find a repository, or paste its link" placeholder="Find one, or paste a link" value={q} onChange={(e) => setQ(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${FIELD} h-11 text-sm`} />
      {repos === null && <Arc className="mt-3 size-4" />}
      <ul className="mt-1 divide-y divide-line">
        {[...(typed && !shown.includes(typed) ? [typed] : []), ...shown].map((r) => (
          <li key={r}>
            <button type="button" disabled={!!doing} onClick={() => void open(r)} className="flex min-h-11 w-full items-center gap-2 text-left font-mono text-sm text-fg disabled:text-muted">
              <span className="min-w-0 flex-1 truncate">{r}</span>
              {doing === r && <Arc className="size-3.5" />}
            </button>
          </li>
        ))}
      </ul>
      <ChooseRepositories page={choose} />
      {problem && <Notice className="mt-2" onDismiss={() => setProblem(null)}>{problem}</Notice>}
    </div>
  );
}

/** The folder a save is of: the project the shell is in, else all of the note's ("") under the note's name. */
export function toSave(cwd: string, title: string): { folder: string; name: string } {
  const [folder, name] = /^\/lab\/work\/[^/]+\/([^/]+)/.exec(cwd) ?? [];
  return folder && name ? { folder, name } : { folder: "", name: title };
}

/** GitHub, above the Assistant's composer: the repository to work on, or what was made to save. */
export function GitHubPart({ machine, title, onOpened, onClose }: { machine: Machine; /** The note's, to name a repository made from it. */ title: () => Promise<string>; onOpened: (repo: string) => void; onClose: () => void }) {
  const [saving, setSaving] = useState(false);
  const [what, setWhat] = useState<ReturnType<typeof toSave> | null>(null);
  const hub = useGitHub();
  const next = typeof window === "undefined" ? "/" : window.location.pathname;
  const connected = hub.status?.connected;
  async function save() {
    setSaving(true);
    const [cwd, name] = await Promise.all([machine.ask({ op: "jobs" }).then((j) => j.cwd, () => ""), title().catch(() => "")]);
    setWhat(toSave(cwd, name));
  }
  return (
    <section aria-label="GitHub" className="max-h-[50dvh] overflow-y-auto border-t border-line pb-3 pt-3">
      <header className="mb-2 flex items-center gap-4">
        <h3 className="flex-1 text-sm font-medium">{!connected ? "Connect GitHub" : saving ? "Save to GitHub" : "Work on a repository"}</h3>
        {connected && <TextButton onClick={() => (saving ? setSaving(false) : void save())}>{saving ? "Open one instead" : "Save instead"}</TextButton>}
        <TextButton onClick={onClose}>Close</TextButton>
      </header>
      {!hub.status ? (
        hub.problem ? <Notice>{hub.problem}</Notice> : <Arc className="size-4" />
      ) : !connected ? (
        <div className="space-y-2">
          <ConnectGitHub status={hub.status} did={hub.did} next={next} />
          {hub.problem && <Notice onDismiss={() => hub.setProblem(null)}>{hub.problem}</Notice>}
        </div>
      ) : !saving ? (
        <OpenRepository machine={machine} choose={hub.status.choose} onOpened={onOpened} />
      ) : what ? (
        <>
          <p className="mb-3 text-sm text-muted">{what.folder ? `The files in ${what.name}.` : "The files the Assistant made for this note."}</p>
          <SaveToGitHub hub={hub} machine={machine} folder={what.folder} repo={repoSlug(what.name)} message="Saved from Pervestiga" next={next} />
        </>
      ) : (
        <Arc className="size-4" />
      )}
    </section>
  );
}

/** What the Assistant asked to save (save_to_github), in its answer. */
export function AskedToSave({ folder, repo, message, onPhone }: { folder: string; repo: string; message: string; onPhone: boolean }) {
  const machine = useContext(MachineCtx);
  const hub = useGitHub();
  if (onPhone || !machine) return <p className="text-sm text-muted">This folder is on your phone. Save it from the Android app.</p>;
  return <SaveToGitHub hub={hub} machine={machine} folder={folder} repo={repo} message={message} next={typeof window === "undefined" ? "/" : window.location.pathname} />;
}
