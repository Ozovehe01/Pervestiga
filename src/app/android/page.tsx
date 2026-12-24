import Link from "next/link";
import { LegalPage, Section, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { ANDROID_APK_32_URL, ANDROID_APK_URL, ANDROID_RELEASES_URL, APP_SIZE } from "@/config/app";

export const metadata = { title: "Android app", description: "Pervestiga for Android: your lab notebook on your phone, with Python and a terminal. Works offline." };

// The Android app: the download (always the newest build), then how to install it. The address to share.
export default function AndroidPage() {
  return (
    <LegalPage path="/android" title="Pervestiga for Android" lead="Your lab notebook on your phone. Notes, Python and a terminal all work on it, without a connection.">
      <section aria-label="Download">
        <ButtonLink href={ANDROID_APK_URL} download className="max-sm:w-full">
          <IconDownload />
          Download for Android
        </ButtonLink>
        <p className="mt-4 max-w-[40rem] text-[15px] leading-relaxed text-muted">
          Free. Android 8 or later, about {APP_SIZE.android}, so Wi-Fi is best. Older 32-bit phone? <a href={ANDROID_APK_32_URL} download className="link">Get the 32-bit version</a>. On a computer? <Link href="/windows" className="link">Pervestiga for Windows</Link>.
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
          <p>Tap Install, open Pervestiga and make an account, or sign in to yours. Notes you made on this site are in it.</p>
        </Topic>
      </Section>
      <Section title="Good to know">
        <Topic title="Where your notes are">
          <p>On your phone, with a copy in your account, so a new phone has them too. Each is also saved as Markdown in <code>Documents/Pervestiga</code>, for any other app to open.</p>
        </Topic>
        <Topic title="What runs where">
          <p>Python runs on the phone. PyTorch, R, Julia, C++ and other heavy work go to a server, with a GPU when the code needs one.</p>
        </Topic>
        <Topic title="Your phone’s files">
          <p>Under a note’s cells, <strong>Terminal</strong> opens a Linux terminal in your phone’s files, once you allow it. In the <strong>Assistant</strong>, <strong>Phone files</strong> gives it one folder to work in, and <strong>Undo</strong> puts back what it changed.</p>
        </Topic>
        <Topic title="Back up to GitHub">
          <p>Tap <strong>GitHub</strong> in the Assistant’s menu, sign in and choose a repository. It is yours, not ours.</p>
        </Topic>
      </Section>
      <Section title="Update it">
        <p>Download it again from this page and install it over the old one, without uninstalling first. <a href={ANDROID_RELEASES_URL} target="_blank" rel="noreferrer noopener" className="link">See what’s new</a>.</p>
      </Section>
    </LegalPage>
  );
}
