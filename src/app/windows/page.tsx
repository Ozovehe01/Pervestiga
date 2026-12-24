import Link from "next/link";
import { LegalPage, Section, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { APP_SIZE, WINDOWS_URL } from "@/config/app";

export const metadata = { title: "Windows app", description: "Pervestiga for Windows: your lab notebook in plain folders on your computer, with cells and a terminal. No account." };

// The Windows app: the download (always the newest build), how to install it, and what it doesn't have yet. The address to share.
export default function WindowsPage() {
  return (
    <LegalPage path="/windows" title="Pervestiga for Windows" lead="Your lab notebook on your computer. Each note is a folder, with its cells and a terminal at work in it. Nothing is sent to us.">
      <section aria-label="Download">
        <ButtonLink href={WINDOWS_URL} download className="max-sm:w-full">
          <IconDownload />
          Download for Windows
        </ButtonLink>
        <p className="mt-4 max-w-[40rem] text-[15px] leading-relaxed text-muted">Free, no account. Windows 10 or 11 (64-bit), about {APP_SIZE.windows}.</p>
      </section>
      <Section title="Install it">
        <Topic title="1. Open the file">
          <p>Open <code>Pervestiga-Setup.exe</code> when it finishes downloading.</p>
        </Topic>
        <Topic title="2. Let it run">
          <p>The installer isn’t signed yet, so Windows may say that it protected your PC. Choose <strong>More info</strong>, then <strong>Run anyway</strong>.</p>
        </Topic>
        <Topic title="3. Write a note">
          <p>Open Pervestiga, start a note and run a cell. The first run fetches Python, so be online for it.</p>
        </Topic>
      </Section>
      <Section title="Good to know">
        <Topic title="Where your notes are">
          <p>In the <code>Pervestiga</code> folder in your user folder, each in a folder of its own: its text, code, data, results and Python packages. They are only there, so back them up as you do your other files.</p>
        </Topic>
        <Topic title="Only on Android for now">
          <p>The Assistant, GPU runs, and the notes in your Pervestiga account. To download a copy of those notes, open <Link href="/account">your account</Link>.</p>
        </Topic>
      </Section>
      <Section title="Update it">
        <p>The app tells you when a newer version is out. Install it over the old one: your notes stay.</p>
      </Section>
    </LegalPage>
  );
}
