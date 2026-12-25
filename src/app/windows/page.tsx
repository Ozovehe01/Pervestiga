import { LegalPage, Section, Steps, Topic } from "@/components/app/legal-page";
import { ButtonLink, IconDownload } from "@/components/ui";
import { APP_SIZE, WINDOWS_URL } from "@/config/app";

export const metadata = { title: "Windows app", description: "Pervestiga for Windows: your lab notebook in plain folders on your computer, with cells and a terminal. An account only for Pervestiga cloud." };

// The Windows app: the download (always the newest build), how to install it, and what it doesn't have yet. The address to share.
export default function WindowsPage() {
  return (
    <LegalPage path="/windows" title="Pervestiga for Windows" lead="Your lab notebook on your computer. Each note is a folder, with its cells and a terminal at work in it.">
      <section aria-label="Download">
        <ButtonLink href={WINDOWS_URL} download className="max-sm:w-full">
          <IconDownload />
          Download for Windows
        </ButtonLink>
        <p className="mt-4 max-w-[40rem] text-[15px] leading-relaxed text-muted">Free. No account needed. Sign up only for Pervestiga cloud and the Assistant.</p>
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
          <p>Pervestiga opens when setup is done. Start a note and run a cell.</p>
        </Steps>
      </Section>
      <Section title="About the app">
        <Topic title="Where your notes are">
          <p>In the <code>Pervestiga</code> folder in your user folder, each in a folder of its own: its text, code, data, results and Python packages. A sub-note’s folder is inside its note’s. Notes you don’t save to the cloud are only there, so back them up as you do your other files.</p>
        </Topic>
        <Topic title="The Assistant">
          <p>Choose <strong>Assistant</strong> at the top of a note and sign in. It works in the note’s folder: it writes cells and text, runs commands, and reads and changes files. It asks before it runs anything on your computer, until you say it needn’t. <strong>Undo</strong> puts back what it changed in the folder.</p>
        </Topic>
        <Topic title="Running in the cloud">
          <p>For a GPU, or for R, Julia, MATLAB, C, C++ and Fortran. Choose <strong>Run in cloud</strong> in a cell’s menu and sign in. The cell’s code is sent to us; the files in the note’s folder aren’t, so it can’t open them there. What it prints and makes comes back into the note.</p>
        </Topic>
        <Topic title="Pervestiga cloud">
          <p>Sign up, then choose <strong>Save to cloud</strong> at the top of a note, or save all of them from <strong>Settings</strong>. Your projects and notes are kept there, with their text, cells and results, and are the same on your other devices. Only you can open them. It is free for now. The files in its data folder stay on your computer. <strong>Settings → Pervestiga cloud</strong> also downloads the notes that are only there.</p>
        </Topic>
        <Topic title="Sharing and saving elsewhere">
          <p><strong>Share</strong> gives people you add, or anyone with the link, a note in the cloud to read. <strong>Save to GitHub…</strong> and <strong>Export…</strong> are in the note’s menu, and need no Pervestiga account.</p>
        </Topic>
      </Section>
      <Section title="Update or uninstall">
        <p>The app downloads a new version by itself and tells you when it is ready. Choose <strong>Restart</strong> to install it.</p>
        <p>To uninstall it, open <strong>Settings → Apps</strong> in Windows. Your notes stay in the <code>Pervestiga</code> folder.</p>
      </Section>
    </LegalPage>
  );
}
