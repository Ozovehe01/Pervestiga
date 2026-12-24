"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { emailForUsername, resendConfirmation, signInWithGoogleRedirect, signInWithPassword } from "@/lib/account/auth";
import { afterSignIn, safeNext } from "@/lib/web/safe-next";
import { looksLikeEmail, normalizeUsername } from "@/lib/account/username";
import { Button, Logo, Notice, TextButton, FIELD } from "@/components/ui";
import { GoogleButton } from "@/components/account/google-button";
import { userMessage, type ErrorAction } from "@/lib/ui/user-message";
import { Strike } from "@/components/ui/strike";

const email = z.email("Enter a valid email.");
const password = z.string().min(8, "Password needs at least 8 characters.");

const UNCONFIRMED = "Confirm your email first. Open the link we sent you.";
const LANDING_ERRORS: Record<string, string> = {
  link: "That link has expired or was already used. Sign in, or resend it.",
  google: "Google sign-in didn't finish. Try again.",
};
const WRONG = "Wrong email, username or password.";

/** Where email links and Google send the user back to; /auth/confirm finishes the sign-in. */
function returnUrl(next: string | null): string {
  return `${window.location.origin}/auth/confirm?next=${encodeURIComponent(safeNext(next))}`;
}

const field = `${FIELD} mt-2.5`;

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const [identifier, setIdentifier] = useState(""); // email or username
  const [pass, setPass] = useState("");
  const [error, setError] = useState<string | null>(LANDING_ERRORS[params.get("error") ?? ""] ?? null);
  const [sent, setSent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function fail(message: string) {
    setLoading(false);
    setError(message);
  }
  /** A Supabase failure in plain words; the raw error goes to the console only. */
  function failWith(e: unknown, action: ErrorAction) {
    const code = (e as { code?: string } | null)?.code;
    if (code === "invalid_credentials") return fail(WRONG);
    return fail(userMessage(e, action));
  }

  async function google() {
    setError(null);
    setLoading(true);
    const { error } = await signInWithGoogleRedirect(returnUrl(next));
    if (error) failWith(error, "sign_in");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSent(null);
    const pw = password.safeParse(pass);
    if (!pw.success) return setError(pw.error.issues[0]?.message ?? "Check your password.");
    setLoading(true);

    const id = identifier.trim();
    let address = id;
    if (!looksLikeEmail(id)) {
      const { data, error } = await emailForUsername(normalizeUsername(id), pass);
      if (error) return failWith(error, "sign_in");
      if (!data) return fail(WRONG);
      address = data;
    }
    const { error } = await signInWithPassword(address, pass);
    if (error?.code === "email_not_confirmed") return fail(UNCONFIRMED);
    if (error) return error.message === "Invalid login credentials" ? fail(WRONG) : failWith(error, "sign_in");
    router.replace(afterSignIn(next));
    router.refresh();
  }

  async function resend() {
    const em = email.safeParse(identifier.trim());
    if (!em.success) return setError("Enter your email to resend the link.");
    setLoading(true);
    const { error } = await resendConfirmation(em.data, returnUrl(next));
    if (error) return failWith(error, "resend");
    setLoading(false);
    setError(null);
    setSent(em.data);
  }

  const canResend = !!sent || error === UNCONFIRMED || params.get("error") === "link";

  return (
    <form onSubmit={submit} noValidate className="mt-8">
      {params.get("deleted") === "1" && (
        <div className="mb-6">
          <Notice tone="info">Your account and everything in it were deleted.</Notice>
        </div>
      )}
      <h1 data-stands className="mb-7 mighty text-[38px] leading-none">Sign in</h1>
      <p className="-mt-3 mb-7 text-[15px] leading-relaxed text-muted">For the notes you made on this site, or one shared with you. To write notes, <Link href="/android" className="text-fg underline underline-offset-4">get the app</Link>.</p>
      <GoogleButton
        disabled={loading}
        onFallback={google}
        onError={fail}
        onSignedIn={() => {
          router.replace(afterSignIn(next));
          router.refresh();
        }}
      />
      <p className="mt-6 mb-2 text-center text-xs text-faint">or</p>
      <input
        aria-label="Email or username"
        placeholder="Email or username"
        type="text"
        autoComplete="username"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        className={field}
      />
      <input
        aria-label="Password"
        placeholder="Password"
        type="password"
        autoComplete="current-password"
        value={pass}
        onChange={(e) => setPass(e.target.value)}
        className={field}
      />
      {error && (
        <Notice className="mt-4">
          {error}
        </Notice>
      )}
      {sent && (
        <p role="status" className="mt-4 text-sm">
          We sent a link to {sent}. {"Open it to confirm, then sign in to the app. Check spam if it's not there."}
        </p>
      )}
      <Button type="submit" disabled={loading} className="mt-8 w-full">
        Sign in
      </Button>
      {canResend && (
        <TextButton onClick={resend} disabled={loading} className="w-full justify-center">
          Resend confirmation email
        </TextButton>
      )}
    </form>
  );
}

/** The page around the form. The strike waits for the form: it grows around the words that are there, and draws the title. */
function Front({ children }: { children?: React.ReactNode }) {
  return (
    <div className="relative isolate min-h-dvh overflow-clip px-5">
      {/* As tall as the screen ever is: a phone's address bar coming and going doesn't redraw it. */}
      {children && <Strike at={0.9} seed={4} spread={0.42} className="h-full min-h-lvh" />}
      <header className="mx-auto flex h-16 w-full max-w-[1400px] items-center lg:px-5">
        <span data-insulator><Logo /></span>
      </header>
      <main data-insulator className="mx-auto w-full max-w-[400px] pt-[8vh]">{children}</main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<Front />}>
      <Front>
        <LoginForm />
      </Front>
    </Suspense>
  );
}
