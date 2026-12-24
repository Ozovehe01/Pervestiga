import Link from "next/link";
import { LegalPage, Section, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { APP_SIZE, WINDOWS_URL } from "@/config/app";

export const metadata = { title: "Windows app", description: "Download Pervestiga for Windows: a research notebook in folders on your computer." };

// The Windows app: the download (always the newest build), how to install it, and what it doesn't have yet. The address to share.
export default function WindowsPage() {
  return (
    <LegalPage path="/windows" title="Pervestiga for Windows" lead="Your notebook on your computer. Each note is a folder, and its cells and your own terminal work in it.">
      <section aria-label="Download">
        <ButtonLink href={WINDOWS_URL} download className="w-full sm:w-auto">
          <IconDownload className="size-[18px]" />
          Download for Windows
        </ButtonLink>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">Free, no account. Windows 10 or 11 (64-bit), about {APP_SIZE.windows}.</p>
      </section>
      <Section title="Install it">
        <Topic title="1. Open the file">
          <p>Open <code>Pervestiga-Setup.exe</code> when it finishes downloading.</p>
        </Topic>
        <Topic title="2. Let it run">
          <p>The installer isn&apos;t signed yet, so Windows may say that it protected your PC. Choose <strong>More info</strong>, then <strong>Run anyway</strong>.</p>
        </Topic>
        <Topic title="3. Write a note">
          <p>Open Pervestiga, start a note and run a cell. The first run fetches Python, so be online for it.</p>
        </Topic>
      </Section>
      <Section title="Good to know">
        <Topic title="Where your notes are">
          <p>In the <code>Pervestiga</code> folder in your user folder. Each note has its text, code, data and results in a folder of its own. They aren&apos;t sent to us.</p>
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
