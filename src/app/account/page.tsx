import Link from "next/link";
import { redirect } from "next/navigation";
import { DeleteAccount } from "@/components/account/delete-account";
import { SignOut } from "@/components/account/sign-out";
import { TakeNotes } from "@/components/account/take-notes";
import { LegalPage, Section, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { ANDROID_APK_URL } from "@/config/app";
import { currentAccount } from "@/lib/server/account";

export const metadata = { title: "Your account" };

// The notebook is an app, not this site. What is left here for someone who has an account: where their
// notes open now, all of them as a download (for those the app isn't out for yet), and leaving. Every
// address the notebook had here, and the link in a confirmation email, end on this page.
export default async function AccountPage() {
  const account = await currentAccount();
  if (!account) redirect("/login?next=/account");
  return (
    <LegalPage path="/account" title="You’re signed in" lead="Pervestiga is an app. Open it on your phone and sign in with this account.">
      <section aria-label="Get the app">
        <ButtonLink href={ANDROID_APK_URL} download className="w-full sm:w-auto">
          <IconDownload className="size-[18px]" />
          Download for Android
        </ButtonLink>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">Notes you made on this site are there too. <Link href="/windows" className="underline underline-offset-4">Pervestiga for Windows</Link> doesn’t open them yet.</p>
      </section>
      <Section title="Your account">
        <Topic title="Your notes">
          <TakeNotes />
        </Topic>
        <Topic title="Signed in">
          <p>
            {account.username && <>@{account.username} · </>}
            {account.email}
          </p>
          <SignOut />
        </Topic>
        <Topic title="Delete account">
          <DeleteAccount name={account.username ?? account.email} />
        </Topic>
      </Section>
    </LegalPage>
  );
}
