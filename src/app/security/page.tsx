import Link from "next/link";
import { Glance, LegalPage, Section, Topic } from "@/components/app/legal-page";

export const metadata = { title: "Security" };

// How Pervestiga keeps notes and connected keys, in plain words. Every claim here is what the code
// does (lib/server/secret-box.ts, the private schema's own-row functions, tests/boundaries.test.ts).
export default function SecurityPage() {
  return (
    <LegalPage path="/security" title="Security" updated="24 December 2026" lead="Your notes are private to you, enforced by the database itself.">
      <Glance
        items={[
          { value: "Private", label: "every note, by default" },
          { value: "AES-256", label: "keys encrypted before storage" },
          { value: "HTTPS", label: "everything in transit" },
          { value: "Isolated", label: "server runs, discarded after" },
        ]}
      />
      <Section title="Your notes">
        <Topic title="Private notes">
          <p>Every note, cell and output is private to your account. The database enforces this (row-level security), so even an app bug can&apos;t show your notes to someone else.</p>
        </Topic>
        <Topic title="Shared notes">
          <p>A share link carries a random 128-bit code that can&apos;t be guessed. The database checks every open: who you added, whether the link is open, and whether it has ended.</p>
          <p>Through a link, only that note and its current figures can be read. Stop sharing, a new link or removing someone works at once. A figure address already handed out expires within two minutes.</p>
        </Topic>
        <Topic title="Search by meaning">
          <p>The assistant finds related notes with a search index made by a small model inside Pervestiga&apos;s database. Only you can search yours, and it&apos;s deleted with the note.</p>
        </Topic>
      </Section>
      <Section title="AI">
        <Topic title="What the AI reads">
          <ul>
            <li><strong>Assistant:</strong> reads a note only when you message it. It may look at the note&apos;s figures, or read another of your notes when your request needs it. Never anyone else&apos;s.</li>
            <li><strong>Fix:</strong> reads only the cell you ask it to fix.</li>
            <li><strong>Referee:</strong> reads the note and its output, and searches the public web using words from your task.</li>
          </ul>
          <p>That text goes to our AI provider, currently Anthropic, which doesn&apos;t train on it. You need no AI account of your own.</p>
        </Topic>
        <Topic title="What the AI can change">
          <p>When you ask for work, the assistant adds, changes and runs code cells in that note, as you would. It writes a short note before and after each cell it adds, edits the note&apos;s text only when asked, never writes over your own words in a cell&apos;s notes, and never touches the outcome.</p>
          <p>New work starts only after you approve a plan. The server refuses any run past that plan&apos;s compute budget. Stop halts it, Undo reverses everything, and other notes change only when you tap Apply.</p>
          <p>It can&apos;t start runs on your own Hugging Face account. The server refuses them.</p>
        </Topic>
        <Topic title="Files on your phone">
          <p>The app opens the folders you choose, and you can disconnect one at any time. Its terminal can also see all your phone&apos;s files, in <code>/sdcard</code>, but only if you allow it when Android asks. The Assistant and every program you run there can then read, change and delete them, and Undo doesn&apos;t cover them. To take it back, turn off access to all files for Pervestiga in the phone&apos;s Settings. When the assistant works in a folder&apos;s terminal, its commands can change and delete files in that folder, as yours can. The app keeps the originals of what a request changed, so Undo puts them back.</p>
        </Topic>
        <Topic title="What we count">
          <p>We count each account&apos;s AI requests, runs and credits. Numbers and times only. Only you see yours, in Settings → Usage.</p>
        </Topic>
      </Section>
      <Section title="Keys and code">
        <Topic title="Hugging Face key">
          <p>For gated or private models and datasets.</p>
          <ul>
            <li><strong>Encrypted</strong> on our server (AES-256-GCM) before it reaches the database.</li>
            <li><strong>Never shown again,</strong> to you or anyone.</li>
            <li><strong>Used only for your work:</strong> your server runs get it as HF_TOKEN. It pushes only to repos Pervestiga created, only when you tap Push or ask the assistant. It can&apos;t change your other repos.</li>
            <li><strong>Yours to revoke:</strong> disconnect in Data under Sources, or on Hugging Face under Connected Apps.</li>
          </ul>
        </Topic>
        <Topic title="Runs on your own Hugging Face account">
          <ul>
            <li><strong>A separate permission,</strong> given on Hugging Face, to start, follow and stop runs. It&apos;s encrypted like the key above, and code you run never gets it.</li>
            <li><strong>Never without you:</strong> a run starts only after you agree to the most it can cost. Hugging Face ends it at the time limit that amount covers.</li>
            <li><strong>Yours to take back:</strong> tap Stop allowing in Data under Sources, or remove Pervestiga on Hugging Face. A run already going continues until its limit unless you stop it.</li>
          </ul>
        </Topic>
        <Topic title="GitHub key">
          <ul>
            <li><strong>Never inside the computer.</strong> Programs there ask our gate for GitHub, and the gate adds the key outside. Nothing you or the Assistant run can read it. On the phone the gate is in the app, and the key is held in memory only.</li>
            <li><strong>The Assistant saves only where you said yes.</strong> The gate refuses to send its work to any other repository. Commands you type in the terminal are yours: they may save wherever your GitHub account may.</li>
            <li><strong>Sign-ins you make in the terminal,</strong> such as <code>gh auth login</code>, are different: they&apos;re kept in that note&apos;s own home folder, and any command in that note can use them, the Assistant&apos;s too. <code>gh auth logout</code> removes one.</li>
            <li><strong>Encrypted</strong> on our server (AES-256-GCM) and never shown again.</li>
            <li><strong>Yours to revoke:</strong> disconnect in Settings, or on GitHub under Applications.</li>
          </ul>
        </Topic>
        <Topic title="The Assistant's computer">
          <p>Your account has its own cloud machine, apart from everyone else&apos;s. It ends about ten minutes after its last command and runs for a day at most; one with a GPU ends two minutes after its last use. It can reach the whole internet. None of our keys are inside it, and the GitHub key you gave Pervestiga never is; your Hugging Face key, if you connected one, is there as HF_TOKEN, as in your server runs. The one on your phone runs inside the app without root. It sees its own files and the folders you connected, and the rest of the phone&apos;s files only if you allowed that.</p>
        </Topic>
        <Topic title="Code you run">
          <p>Runs on your phone stay on your phone. Server runs use an isolated sandbox that is discarded after. A run on your own Hugging Face account uses a machine there instead, with open internet access. The sandbox&apos;s network reaches common dataset sites unless you ask for more.</p>
        </Topic>
        <Topic title="In transit and at rest">
          <p>All traffic is encrypted (HTTPS). The database is encrypted on disk (AES-256). Passwords are kept only as a one-way hash.</p>
        </Topic>
      </Section>
      <Section title="Contact">
        <Topic title="Report a problem">
          <p>Email abdulcosman01@gmail.com with steps to reproduce. Please don&apos;t access others&apos; data or go public before it&apos;s fixed. We reply within a few days.</p>
          <p>See also the <Link href="/privacy">privacy policy</Link>.</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
