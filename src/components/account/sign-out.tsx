"use client";
import { useState } from "react";
import { signOut } from "@/lib/account/auth";
import { Button } from "../ui";

export function SignOut() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="soft"
      loading={busy}
      onClick={() => {
        setBusy(true);
        // A full load: nothing of the account stays on the page.
        void signOut().catch(() => {}).then(() => window.location.assign("/"));
      }}
    >
      Sign out
    </Button>
  );
}
