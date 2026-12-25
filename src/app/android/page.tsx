import Link from "next/link";
import { LegalPage, Section, Steps, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { ANDROID_APK_32_URL, ANDROID_APK_URL, ANDROID_RELEASES_URL, APP_SIZE } from "@/config/app";

export const metadata = { title: "Android app", description: "Pervestiga for Android: your lab notebook on your phone, with Python and a terminal. Works offline." };

// The Android app: the download (always the newest build), then how to install it. The address to share.
export default function AndroidPage() {
  return (
    <LegalPage path="/android" title="Pervestiga for Android" lead="Your lab notebook on your phone. Notes, Python and a terminal, with or without a connection.">
      <section aria-label="Download">
        <ButtonLink href={ANDROID_APK_URL} download className="max-sm:w-full">
          <IconDownload />
          Download for Android
        </ButtonLink>
        <p className="mt-4 max-w-[40rem] text-[15px] leading-relaxed text-muted">
          Free. No account needed. Sign up only for Pervestiga cloud and the Assistant. On a computer, get <Link href="/windows" className="link">Pervestiga for Windows</Link>.
        </p>
      </section>
      <Section title="System requirements">
        <ul>
          <li>Android 8 or later</li>
          <li>{APP_SIZE.android} to download, so Wi-Fi is best</li>
          <li>A 64-bit phone, as almost all are. For an older one, <a href={ANDROID_APK_32_URL} download>download the 32-bit version</a>, where the terminal runs only in the cloud</li>
        </ul>
      </Section>
      <Section title="Install on Android">
        <Steps>
          <p>Download Pervestiga, then open <code>pervestiga.apk</code>.</p>
          <p>If Android asks, allow installs from your browser or Files app, then tap <strong>Install</strong>.</p>
          <p>Open Pervestiga, start a note and run a cell.</p>
        </Steps>
      </Section>
      <Section title="About the app">
        <Topic title="Where your notes are">
          <p>On your phone, with a folder for each in <code>Documents/Pervestiga</code> that other apps can read. A sub-note’s folder is inside its note’s. Notes you don’t save to the cloud are only there, so save or export the ones you want to keep if you lose the phone.</p>
        </Topic>
        <Topic title="Pervestiga cloud">
          <p>Sign up, then tap <strong>Save to cloud</strong> under a note’s title, or save all of them from <strong>Settings</strong>. Your projects and notes are kept there, with their text, cells and results, and are the same on your other devices. Only you can open them. It is free for now. The files in its data folder stay on your phone.</p>
          <p>If you had an account before this version, or used Pervestiga in a browser, sign in: those notes are in the cloud and stay there until you take them out.</p>
        </Topic>
        <Topic title="What runs where">
          <p>Python runs on the phone. PyTorch, R, Julia, C++ and other heavy work run in the cloud, with a GPU when the code needs one. You’re asked before a cell goes there.</p>
        </Topic>
        <Topic title="Your phone’s files">
          <p>Under a note’s cells, <strong>Terminal</strong> opens a Linux terminal in your phone’s files, once you allow it. In the <strong>Assistant</strong>, <strong>Phone files</strong> gives it one folder to work in, and <strong>Undo</strong> puts back what it changed.</p>
        </Topic>
        <Topic title="Back up to GitHub">
          <p>Tap <strong>Connect GitHub</strong> in Settings and enter the code it shows on GitHub’s page. Every note, terminal and the Assistant can then open and save your repositories.</p>
        </Topic>
      </Section>
      <Section title="Update or uninstall">
        <p>Download it again from this page and install it over the old one. <a href={ANDROID_RELEASES_URL} target="_blank" rel="noreferrer noopener" className="link">Release notes</a>.</p>
        <p>If you uninstall it, your notes stay in <code>Documents/Pervestiga</code>. Install it again and it finds them by itself. Android asks you once to let it open them.</p>
      </Section>
    </LegalPage>
  );
}
