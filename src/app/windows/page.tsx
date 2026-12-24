import Link from "next/link";
import { LegalPage, Section, Steps, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { APP_SIZE, WINDOWS_URL } from "@/config/app";

export const metadata = { title: "Windows app", description: "Pervestiga for Windows: your lab notebook in plain folders on your computer, with cells and a terminal. An account only for the cloud." };

// The Windows app: the download (always the newest build), how to install it, and what it doesn't have yet. The address to share.
export default function WindowsPage() {
  return (
    <LegalPage path="/windows" title="Pervestiga for Windows" lead="Your lab notebook on your computer. Each note is a folder, with its cells and a terminal at work in it.">
      <section aria-label="Download">
        <ButtonLink href={WINDOWS_URL} download className="max-sm:w-full">
          <IconDownload />
          Download for Windows
        </ButtonLink>
        <p className="mt-4 max-w-[40rem] text-[15px] leading-relaxed text-muted">Free. Sign in only to run cells in the cloud.</p>
      </section>
      <Section title="System requirements">
        <ul>
          <li>Windows 10 or later, 64-bit</li>
          <li>{APP_SIZE.windows} to download</li>
          <li>A connection for the first run, which fetches Python</li>
        </ul>
      </Section>
      <Section title="Install on Windows">
        <Steps>
          <p>Download Pervestiga, then open <code>Pervestiga-Setup.exe</code>.</p>
          <p>If Windows says that it protected your PC, choose <strong>More info</strong>, then <strong>Run anyway</strong>. It says so because the installer isn’t signed.</p>
          <p>Open Pervestiga, start a note and run a cell.</p>
        </Steps>
      </Section>
      <Section title="About the app">
        <Topic title="Where your notes are">
          <p>In the <code>Pervestiga</code> folder in your user folder, each in a folder of its own: its text, code, data, results and Python packages. They are only there, so back them up as you do your other files.</p>
        </Topic>
        <Topic title="Running in the cloud">
          <p>For a GPU, or for R, Julia, MATLAB, C, C++ and Fortran. Choose <strong>Run in cloud</strong> in a cell’s menu and sign in. The cell’s code is sent to us; the files in the note’s folder aren’t, so it can’t open them there. What it prints and makes comes back into the note.</p>
        </Topic>
        <Topic title="Only on Android">
          <p>The Assistant, and the notes in your Pervestiga account. To download a copy of those notes, open <Link href="/account">your account</Link>.</p>
        </Topic>
      </Section>
      <Section title="Update">
        <p>The app tells you when a newer version is out. Install it over the old one: your notes stay.</p>
      </Section>
    </LegalPage>
  );
}
