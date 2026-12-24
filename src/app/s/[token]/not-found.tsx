import type { Metadata } from "next";
import { Page } from "@/components/app/page-frame";
import { ButtonLink } from "@/components/ui";

export const metadata: Metadata = { title: "Link not active", robots: { index: false, follow: false } };

// A shared link that doesn't open a note: never made, stopped, reset, or past its end date. It says
// so without telling which (that is the owner's business), and what to do.
export default function SharedLinkNotFound() {
  return (
    <Page title="This link isn’t active" lead="The note’s owner may have stopped sharing it, made a new link, or set this one to end. Ask them for a new link.">
      <ButtonLink href="/">Go to Pervestiga</ButtonLink>
    </Page>
  );
}
