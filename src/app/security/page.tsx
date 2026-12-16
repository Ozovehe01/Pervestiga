import Link from "next/link";
import { Glance, LegalPage, Section, Topic } from "@/components/app/legal-page";

export const metadata = { title: "Security" };

// How Pervestiga keeps notes and connected keys, in plain words. Every claim here is what the code
// does (lib/server/secret-box.ts, the private schema's own-row functions, tests/boundaries.test.ts).
export default function SecurityPage() {
  return (
    <LegalPage path="/security" title="Security" updated="16 December 2026" lead="Your notes are private to you, enforced by the database itself.">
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
          <p>By default, that text goes to our AI provider, Anthropic, which doesn&apos;t train on it — you need no AI account of your own. If you choose GLM 5.3 (or connect OpenRouter as a free backup when your credits run out or Claude is down), requests go to OpenRouter using your connected key.</p>
        </Topic>
        <Topic title="What the AI can change">
          <p>When you ask for work, the assistant adds, changes and runs code cells in that note, as you would. It edits the note&apos;s text only when asked, and never touches cell notes or the outcome.</p>
          <p>New work starts only after you approve a plan. The server refuses any run past that plan&apos;s compute budget. Stop halts it, Undo reverses everything, and other notes change only when you tap Apply.</p>
        </Topic>
        <Topic title="What we count">
          <p>We count each account&apos;s AI requests, runs and credits. Numbers and times only. Only you see yours, in Settings → Usage.</p>
        </Topic>
      </Section>
      <Section title="Keys and code">
        <Topic title="Connected keys (Hugging Face & OpenRouter)">
          <p>You can optionally connect Hugging Face (for gated or private models and datasets) and OpenRouter (for free GLM 5.3 and automatic free backup).</p>
          <ul>
            <li><strong>Encrypted</strong> on our server (AES-256-GCM) before they reach the database.</li>
            <li><strong>Never shown again,</strong> to you or anyone.</li>
            <li><strong>Used only for your work:</strong> your server runs get your Hugging Face key as HF_TOKEN (pushing only to repos Pervestiga created when you tap Push or ask the assistant), and your OpenRouter key is used only for your own AI requests.</li>
            <li><strong>Yours to revoke:</strong> disconnect Hugging Face on the Data page under Sources, disconnect OpenRouter in Settings → AI, or revoke either on the provider&apos;s site.</li>
          </ul>
        </Topic>
        <Topic title="Code you run">
          <p>Browser runs stay in your browser. Server runs use an isolated sandbox that is discarded after. Its network reaches common dataset sites unless you ask for more.</p>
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
