import Link from "next/link";
import { LegalPage, Section, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { ANDROID_APK_32_URL, ANDROID_APK_URL, ANDROID_RELEASES_URL, APP_SIZE } from "@/config/app";

export const metadata = { title: "Android app", description: "Download Pervestiga for Android: a research notebook on your phone, offline too." };

const LINK = "underline underline-offset-4";

// The Android app: the download (always the newest build), then how to install it. The address to share.
export default function AndroidPage() {
  return (
    <LegalPage path="/android" title="Pervestiga for Android" lead="Your notebook on your phone. Python runs on it, the Assistant works there too, and everything opens and saves offline.">
      <section aria-label="Download">
        <ButtonLink href={ANDROID_APK_URL} download className="w-full sm:w-auto">
          <IconDownload className="size-[18px]" />
          Download for Android
        </ButtonLink>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          Free. Android 8 or later, about {APP_SIZE.android}, so Wi-Fi is best. Older 32-bit phone? <a href={ANDROID_APK_32_URL} download className={LINK}>Get the 32-bit version</a>. On a computer? <Link href="/windows" className={LINK}>Pervestiga for Windows</Link>.
        </p>
      </section>
      <Section title="Install it">
        <Topic title="1. Open the file">
          <p>Open <code>pervestiga.apk</code> when it finishes downloading.</p>
        </Topic>
        <Topic title="2. Allow the install">
          <p>If Android asks, allow installs from your browser or Files app.</p>
        </Topic>
        <Topic title="3. Sign in">
          <p>Tap Install, open Pervestiga and make an account, or sign in to yours. Notes you made on this site are there.</p>
        </Topic>
      </Section>
      <Section title="Work on your phone's files">
        <Topic title="1. Choose a folder">
          <p>In a note, open the <strong>Assistant</strong> and tap <strong>Phone files</strong>. What it changes in a folder you choose can be undone. The terminal opens in all your phone&apos;s files, once you allow it.</p>
        </Topic>
        <Topic title="2. Say what to do">
          <p>The Assistant edits the files there, runs them and fixes what breaks. Undo puts back what a request changed. To type commands yourself, tap <strong>Terminal</strong> under the note&apos;s cells.</p>
        </Topic>
        <Topic title="3. Save it to GitHub">
          <p>Tap <strong>GitHub</strong> in the Assistant&apos;s menu. Sign in and choose repositories once, then save the folder to a repository.</p>
        </Topic>
      </Section>
      <Section title="Update it">
        <p>Download it again from this page and install it over the old one. Don&apos;t uninstall first: that keeps your notes and settings. <a href={ANDROID_RELEASES_URL} target="_blank" rel="noreferrer noopener" className={LINK}>See what&apos;s new</a>.</p>
      </Section>
    </LegalPage>
  );
}
