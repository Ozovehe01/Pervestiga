"use client";
// The user's GitHub connection from the browser (/api/github).
import type { GitHubRepo, GitHubStatus } from "./ai/github";
import { said } from "./lab/routes";

const ask = async <T>(method: "GET" | "POST" | "DELETE", body?: unknown) =>
  said<T>(await fetch("/api/github", { method, cache: "no-store", ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) }), "GitHub can’t be reached right now. Try again.");

export const github = {
  status: () => ask<GitHubStatus>("GET"),
  token: (token: string) => ask<GitHubStatus>("POST", { op: "token", token }),
  save: (repo: string, isPrivate: boolean) => ask<GitHubRepo>("POST", { op: "save", repo, private: isPrivate }),
  repos: async () => (await ask<{ repos: string[] }>("POST", { op: "repos" })).repos,
  disallow: (repo: string) => ask<GitHubStatus>("POST", { op: "disallow", repo }),
  disconnect: () => ask<GitHubStatus>("DELETE"),
};
