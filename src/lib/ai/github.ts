// GitHub as the workspace's machines use it (the Android app's core GitHub.kt does the same): how git is
// told to reach it, and the commands that save a folder there. git never holds the user's key: it asks
// a gate that adds it (lib/server/github.ts for the cloud's machine, the app itself for the phone's), and
// the gate lets a push through only to a repository the user said yes to.
import { z } from "zod";

/** Said with every request to the gate: who asks. */
export const GIT_TICKET_HEADER = "x-pervestiga-git";

const PART = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
/** "owner/name" from however it is written (a link, with .git); null when it isn't a repository. */
export function repoName(text: string): string | null {
  const t = text.trim().replace(/^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/|github\.com\/)/i, "").replace(/\/+$/, "").replace(/\.git$/i, "");
  const parts = t.split("/");
  return parts.length === 2 && parts.every((p) => PART.test(p)) ? t : null;
}

/** A name GitHub takes, from a folder's or a note's: "My Thesis (final)" is "My-Thesis-final". */
export const repoSlug = (text: string): string =>
  text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").replace(/-?\.git$/i, "").slice(0, 80) || "my-project";

/** What git asks the gate for; null when it is nothing git asks. Writing is a push. */
export function gitAsk(method: string, path: string, service: string | null): { repo: string; to: string; writes: boolean } | null {
  const m = /^\/?([^/]+\/[^/]+)\/(info\/refs|git-upload-pack|git-receive-pack)$/.exec(path);
  const repo = m && repoName(m[1]!);
  if (!repo) return null;
  const what = m[2]!;
  if (what === "info/refs" ? method !== "GET" || (service !== "git-upload-pack" && service !== "git-receive-pack") : method !== "POST") return null;
  return { repo, to: `https://github.com/${repo}.git/${what}${what === "info/refs" ? `?service=${service}` : ""}`, writes: (what === "info/refs" ? service : what) === "git-receive-pack" };
}

const API_HOSTS = new Set(["api.github.com", "uploads.github.com"]);

/** Where gh's question goes (pv_gh.py puts the host first); null when it isn't one for GitHub. */
export function gitHubAsk(path: string): string | null {
  const p = path.replace(/^\/+/, "");
  return API_HOSTS.has(p.split("/")[0]!) ? `https://${p}` : null;
}

/** Whether a question put to GitHub's GraphQL can only read. What can't be told apart isn't taken for one. */
export function onlyReads(query: string): boolean {
  let depth = 0, start = true, any = false; // start: a definition starts here
  for (let i = 0; i < query.length; i++) {
    const c = query[i]!;
    if (c === "#") {
      while (i + 1 < query.length && !/[\n\r]/.test(query[i]!)) i++;
    } else if (query.startsWith('"""', i)) {
      i += 3;
      while (i < query.length && !query.startsWith('"""', i)) i += query.startsWith('\\"""', i) ? 4 : 1;
      i += 2;
    } else if (c === '"') {
      i++;
      while (i < query.length && query[i] !== '"') i += query[i] === "\\" ? 2 : 1;
    } else if ("{([".includes(c)) {
      if (depth === 0 && start) {
        if (c !== "{") return false;
        any = true;
        start = false;
      }
      depth++;
    } else if ("})]".includes(c)) {
      if (--depth < 0) return false;
      if (depth === 0 && c === "}") start = true;
    } else if (depth === 0 && start && /[\p{L}_]/u.test(c)) {
      const word = /^[\p{L}\p{N}_]+/u.exec(query.slice(i))![0];
      if (word !== "query" && word !== "fragment") return false;
      any = true;
      start = false;
      i += word.length - 1;
    }
  }
  return any && depth === 0;
}

/** Said to the Assistant where gh would change something on GitHub. */
export const ONLY_READS = "Nothing was changed: with gh the Assistant only reads GitHub. It saves work there with save_to_github, or git push to a repository the user said yes to. Anything else the user runs in the terminal.";

/** Said by git to whoever pushed where the user hasn't said yes. */
export const notAllowed = (repo: string) => `Nothing was sent: the user hasn't said yet that Pervestiga may save to ${repo}. Tap GitHub in the Assistant and save there once; then git push works. (The Assistant asks with save_to_github.)`;

export interface GitUser { login: string; id?: number }

/** Said by git where it needs the user's account and has none. */
export const NOT_CONNECTED = "GitHub is not connected yet. Connect it in Pervestiga to use it in every note, or run gh auth login to use it in this one. Then run the command again.";

/** git's settings on a machine: github.com by way of the gate at `base`, and the user's own name on commits. Without a connection git is left to itself, and says how to connect before it asks who is there. */
export function gitConfig(to: { base: string; ticket?: string; user: GitUser } | null): string {
  const lines = ["# Kept by Pervestiga.", "[init]", "\tdefaultBranch = main", "[safe]", "\tdirectory = *", "[advice]", "\tdetachedHead = false"];
  if (to) {
    const at = `${to.base.replace(/\/+$/, "")}/`;
    lines.push(
      `[url "${at}"]`, ...["https://github.com/", "git@github.com:", "ssh://git@github.com/"].map((u) => `\tinsteadOf = ${u}`),
      ...(to.ticket ? [`[http "${at}"]`, `\textraHeader = "${GIT_TICKET_HEADER}: ${to.ticket}"`] : []),
      "[user]", `\tname = ${to.user.login}`, `\temail = ${to.user.id ? `${to.user.id}+` : ""}${to.user.login}@users.noreply.github.com`,
    );
  } else lines.push('[credential "https://github.com"]', `\thelper = "!f() { [ \\"$1\\" != get ] || echo '${NOT_CONNECTED}' >&2; }; f"`);
  return lines.join("\n") + "\n";
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Never saved to GitHub: what tools rebuild, and files that hold passwords or keys. */
const NOT_SAVED = ["node_modules/", ".venv/", "venv/", "__pycache__/", ".cache/", ".next/", ".gradle/", ".ipynb_checkpoints/", ".DS_Store", "Thumbs.db", ".env", ".env.*", "!.env.example", "*.pem", "*.key", "*.p12", "*.keystore", "id_rsa*", "id_ed25519*"];

/**
 * The commands that save `folder` to `repo`, in the shell the Assistant uses. New work goes on
 * top of what is there: nothing on GitHub is ever written over, and a file only there is brought in.
 */
export function saveScript({ folder, repo, message, install = false, skip = [] }: { /** "": the note's own. */ folder: string; repo: string; message: string; /** The phone's Linux installs git the first time. */ install?: boolean; /** Folders in it that are not part of it: the user's connected ones, seen in the note's. */ skip?: readonly string[] }): string {
  return [
    `cd ${folder ? quote(folder) : '"$PV_WORKDIR"'} || exit 1`,
    ...(install ? [`git --version >/dev/null || exit 1`] : []),
    // The folder's own repository, not one it happens to be inside.
    `[ -e .git ] || git init -q || exit 1`,
    `git remote set-url origin https://github.com/${repo}.git 2>/dev/null || git remote add origin https://github.com/${repo}.git || exit 1`,
    `mkdir -p .git/info`,
    `printf '%s\\n' ${[...NOT_SAVED, ...skip.map((f) => `/${f.replace(/[\\*?[\]#! ]/g, "\\$&")}/`)].map(quote).join(" ")} > .git/info/exclude`,
    // GitHub refuses a file over 100 MB, and the whole save with it.
    `find . -path ./.git -prune -o -type f -size +99999k -print | sed 's|^\\.||' | tee -a .git/info/exclude | sed 's|^/|Too large for GitHub, left out: |'`,
    `branch=$(git ls-remote --symref origin HEAD | sed -n 's|^ref: refs/heads/\\(.*\\)[[:space:]]HEAD$|\\1|p')`,
    `here=$(git symbolic-ref -q --short HEAD || echo main)`,
    `if [ -n "$branch" ]; then`,
    `  git fetch -q origin "$branch" || exit 1`,
    `  if ! git rev-parse -q --verify HEAD >/dev/null; then`,
    `    git symbolic-ref HEAD "refs/heads/$branch" && git update-ref "refs/heads/$branch" FETCH_HEAD && git reset -q && git ls-files -d -z | xargs -0 -r git checkout -q --`,
    `    here=$branch`,
    `  fi`,
    `fi`,
    `was=$(git rev-parse -q --verify HEAD)`,
    `git add -A || exit 1`,
    `git diff --cached --quiet && git rev-parse -q --verify HEAD >/dev/null || git commit -q -m ${quote(message)} || exit 1`,
    `if [ -n "$branch" ] && [ "$here" = "$branch" ] && ! git merge-base --is-ancestor FETCH_HEAD HEAD; then`,
    `  git merge -q --no-edit FETCH_HEAD || { git merge --abort 2>/dev/null; echo "The same lines were changed on GitHub and here, so nothing was sent. Ask the Assistant to bring them together."; exit 1; }`,
    `fi`,
    // The cloud's way to GitHub takes about 4 MB at a time; the save is undone, so what is too large can be left out of the next.
    `if ! said=$(git push -q -u origin "HEAD:refs/heads/$here" 2>&1); then`,
    `  echo "$said"`,
    `  case "$said" in *"HTTP 413"*) if [ -n "$was" ]; then git reset -q --soft "$was"; else git update-ref -d HEAD; fi; echo "There is more than 4 MB to send, too much for the cloud at once, so nothing was saved. Take large files out of the folder, or save it from the phone.";; esac`,
    `  exit 1`,
    `fi`,
    `git log --oneline -1`,
    `echo "Saved to github.com/${repo}"`,
  ].join("\n");
}

// Said first in a command of these, so what is shown is what it does and not how.
const NAMED = /^# (Save to GitHub|Open from GitHub): ([\w.-]+\/[\w.-]+)\n/;
export const saveCommand = (o: Parameters<typeof saveScript>[0]) => `# Save to GitHub: ${o.repo}\n${saveScript(o)}`;
/** Copies a repository into a folder of its own name and goes there. */
export const openCommand = (repo: string, install = false) =>
  `# Open from GitHub: ${repo}\n${install ? "git --version >/dev/null || exit 1\n" : ""}cd "$PV_WORKDIR" && git clone https://github.com/${repo}.git && cd ${quote(repo.split("/")[1]!)} && ls`;
/** A command as the user is shown it. */
export const commandShown = (command: string) => {
  const m = NAMED.exec(command);
  return m ? `${m[1]}: ${m[2]}` : command;
};

/** What the app says of the connection; never the key. */
export const githubStatus = z.object({
  connected: z.boolean(),
  login: z.string().nullable(),
  repos: z.array(z.string()),
  /** Connecting with one tap is set up on this server; without it, a token is pasted. */
  signIn: z.boolean(),
  /** GitHub's own page where the user picks the repositories Pervestiga may open; null when it may open all of theirs. */
  choose: z.string().nullable().default(null),
});
export type GitHubStatus = z.infer<typeof githubStatus>;
/** A repository made ready to be saved to. */
export interface GitHubRepo { repo: string; url: string; made: boolean; private: boolean }

export const githubAsk = z.discriminatedUnion("op", [
  z.object({ op: z.literal("token"), token: z.string().trim().regex(/^(?:github_pat_|gh[pousr]_)[A-Za-z0-9_]{20,300}$/, "That doesn’t look like a GitHub token. It starts with github_pat_ or ghp_: copy it again and paste it whole.") }),
  z.object({ op: z.literal("save"), repo: z.string().trim().min(1, "Give the repository a name").max(210), private: z.boolean().default(true) }),
  z.object({ op: z.literal("repos") }),
  z.object({ op: z.literal("disallow"), repo: z.string().trim().min(3).max(210) }),
]);
