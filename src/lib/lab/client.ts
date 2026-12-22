"use client";
// The model lab from the browser: the app's /api/lab routes (./routes.ts) with the page's own fetch.
import type { ModelLab } from "@/lib/ai/agent";
import { modelLabOf } from "./routes";

export const modelLab: ModelLab = modelLabOf((url, init) => fetch(url, { cache: "no-store", ...init, ...(init?.body ? { headers: { "content-type": "application/json" } } : {}) }));
