// The full-page screens for a crash and a missing page (app/error.tsx, global-error.tsx,
// not-found.tsx). Never shows the error itself: the raw error goes to the console only.
import { Button, ButtonLink } from "../ui";
import { Page } from "./page-frame";

export const SCREEN_TEXT = {
  crash: { title: "Something went wrong", body: "This page hit a problem. Try again, or go back home." },
  missing: { title: "Page not found", body: "This page doesn’t exist or was moved." },
} as const;

export function ErrorScreen({ kind, onRetry }: { kind: keyof typeof SCREEN_TEXT; onRetry?: () => void }) {
  const t = SCREEN_TEXT[kind];
  return (
    <Page title={t.title} lead={t.body}>
      <div className="flex flex-wrap gap-3">
        {onRetry && <Button onClick={onRetry}>Try again</Button>}
        <ButtonLink href="/" variant={onRetry ? "soft" : "primary"}>
          Go home
        </ButtonLink>
      </div>
    </Page>
  );
}
