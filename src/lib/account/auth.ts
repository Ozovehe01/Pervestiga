// Sign-in and sign-out, from the browser (accounts are made in the app). The one place the client talks
// to the auth provider (Supabase Auth and a few of its database functions today): screens call these
// and never the provider, so moving to another provider means rewriting this file only.
//
// Every call returns the provider's error as is (or null): screens turn it into plain words with
// lib/ui/user-message.ts, which reads its `code` / `message`.
import { supabase } from "@/lib/data/supabase/client";

type ProviderError = { code?: string; message: string };
type Outcome<T = undefined> = { data: T; error: null } | { data: null; error: ProviderError };

const done = <T>(data: T): Outcome<T> => ({ data, error: null });
const failed = <T>(error: ProviderError): Outcome<T> => ({ data: null, error });

/** The email behind a username, when the password matches (null: no such pair). */
export async function emailForUsername(username: string, password: string): Promise<Outcome<string | null>> {
  const { data, error } = await supabase().rpc("login_email", { username, password });
  return error ? failed(error) : done((data as string | null) ?? null);
}

export async function signInWithPassword(email: string, password: string): Promise<Outcome> {
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  return error ? failed(error) : done(undefined);
}

export async function resendConfirmation(email: string, returnTo: string): Promise<Outcome> {
  const { error } = await supabase().auth.resend({ type: "signup", email, options: { emailRedirectTo: returnTo } });
  return error ? failed(error) : done(undefined);
}

/** Google, by leaving for Google's page and coming back to `returnTo` (when the popup can't be used). */
export async function signInWithGoogleRedirect(returnTo: string): Promise<Outcome> {
  const { error } = await supabase().auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnTo } });
  return error ? failed(error) : done(undefined);
}

/** Google, with the ID token its popup returned (`nonce`: the raw value whose hash Google got). */
export async function signInWithGoogleToken(token: string, nonce: string): Promise<Outcome> {
  const { error } = await supabase().auth.signInWithIdToken({ provider: "google", token, nonce });
  return error ? failed(error) : done(undefined);
}

export async function signOut(): Promise<void> {
  await supabase().auth.signOut();
}
