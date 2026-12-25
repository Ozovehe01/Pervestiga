import Link from "next/link";
import { Glance, LegalPage, Section, Topic } from "@/components/app/legal-page";

export const metadata = { title: "Security", description: "How Pervestiga protects your notes, keys and code, on your device and in your account." };

// How Pervestiga keeps notes and connected keys, in plain words: on the device first, then in an account. Every claim here is what the code
// does (lib/server/secret-box.ts, the private schema's own-row functions, tests/boundaries.test.ts).
export default function SecurityPage() {
  return (
    <LegalPage path="/security" title="Security" updated="25 December 2026" lead="Your notes are on your own device, and stay there unless you save them to Pervestiga cloud.">
      <Glance
        items={[
          { value: "Your device", label: "is where your notes stay, unless you save them to the cloud" },
          { value: "Notes in the cloud", label: "are private to you until you share them" },
          { value: "Keys", label: "encrypted before they are stored (AES-256)" },
          { value: "Server runs", label: "isolated, and the machine deleted afterwards" },
        ]}
      />
      <Section title="On your device">
        <Topic title="The Windows app">
          <p>Your notes are ordinary files in your user folder, as safe as the rest of your computer. The app goes online for Python, the packages you install, its own updates, the Assistant, the cells you run in the cloud and the notes you save to Pervestiga cloud. If you sign in, Windows encrypts the sign-in so that only your Windows account can read it. Cells and the terminal run as you, so they can do whatever a program you start can.</p>
        </Topic>
        <Topic title="The Android app">
          <p>Python and a small Linux run inside the app, without root. They see the app’s own files and the folders you choose.</p>
          <p>Your notes, with their conversations, are also in <code>Documents/Pervestiga</code>, so that they outlive the app. An app you allow to see all your files can read them there.</p>
          <p>If you allow it when Android asks, they see all your phone’s files. The Assistant and every program you run in the terminal can then change and delete them, and Undo doesn’t cover that. To take it back, turn off access to all files for Pervestiga in the phone’s Settings.</p>
        </Topic>
      </Section>
      <Section title="In your account">
        <Topic title="Private notes">
          <p>Pervestiga cloud has only the projects and notes you save there, with their cells and output, each under its owner. The database itself checks who is asking, and lets only you read them.</p>
        </Topic>
        <Topic title="Shared notes">
          <p>A link carries a random 128-bit code that can’t be guessed. Each time it is opened, the database checks who may read the note and whether the link has ended.</p>
          <p>A link shows that note and its current figures, and nothing else. Stop sharing, a new link or removing someone takes effect at once; a figure that was already open expires within two minutes.</p>
        </Topic>
        <Topic title="Finding related notes">
          <p>The Assistant finds related notes with an index made inside Pervestiga’s own database. Only you can search yours, and a note’s entry goes when the note does.</p>
        </Topic>
      </Section>
      <Section title="AI">
        <Topic title="What the AI reads">
          <ul>
            <li><strong>Assistant:</strong> the note you message it from, and its figures. Another of your notes only when your request needs it, and never anyone else’s.</li>
            <li><strong>Fix:</strong> only the cell you ask it to fix.</li>
            <li><strong>Referee:</strong> the note and its output. It also searches the public web with words from your task.</li>
          </ul>
          <p>This goes to our AI provider, Anthropic, which doesn’t train on it.</p>
        </Topic>
        <Topic title="What the AI can change">
          <p>The Assistant adds, changes and runs cells in the note you ask it to work on, with a short note before and after each one it adds. It edits the note’s own text only when asked, never writes over your words in a cell’s notes, and never marks the outcome.</p>
          <p>New work starts only after you approve its plan, and the server refuses any run past the plan’s budget. Stop halts it and Undo reverses it. Your other notes change only when you tap Apply.</p>
          <p>It can’t start runs on your own Hugging Face account: the server refuses them.</p>
        </Topic>
        <Topic title="On your computer">
          <p>The Assistant works in the note’s folder. Until you turn it off for a note, it asks before each command and each cell it runs on your computer, and it always asks before it opens a file outside the folder. A command you allow can do whatever a program you start can, and Undo covers only the note’s folder.</p>
        </Topic>
        <Topic title="Folders you connect on Android">
          <p>The Assistant works in the folder you choose, and you can disconnect it at any time. The app keeps the originals of what a request changed there, so Undo puts them back.</p>
        </Topic>
        <Topic title="Usage data">
          <p>AI requests, runs and credits: how many and when, never what was in them. Yours are in Settings → Usage.</p>
        </Topic>
      </Section>
      <Section title="Keys">
        <Topic title="Hugging Face key">
          <p>For gated or private models and datasets.</p>
          <ul>
            <li><strong>Encrypted</strong> on our server (AES-256-GCM) before it reaches the database.</li>
            <li><strong>Never shown again,</strong> to you or anyone.</li>
            <li><strong>Used only for your work:</strong> your server runs get it as HF_TOKEN. It can change only the repositories Pervestiga created, and pushes only when you tap Push or ask the Assistant.</li>
            <li><strong>Yours to revoke:</strong> disconnect in Data under Sources, or on Hugging Face under Connected Apps.</li>
          </ul>
        </Topic>
        <Topic title="Runs on your own Hugging Face account">
          <ul>
            <li><strong>A separate permission,</strong> given on Hugging Face, to start, follow and stop runs. It’s encrypted like the key above, and code you run never gets it.</li>
            <li><strong>Never without you:</strong> a run starts only after you agree to the most it can cost. Hugging Face ends it at the time limit that amount covers.</li>
            <li><strong>Yours to take back:</strong> tap Stop allowing in Data under Sources, or remove Pervestiga on Hugging Face. A run already going continues until its limit unless you stop it.</li>
          </ul>
        </Topic>
        <Topic title="GitHub key">
          <ul>
            <li><strong>Out of reach of what you run.</strong> When a program needs GitHub, Pervestiga adds the key outside the machine the program runs on, so neither your code nor the Assistant’s can read it. On the phone the app does this.</li>
            <li><strong>The Assistant saves only where you said yes.</strong> Its work is refused for any other repository. Commands you type yourself can save wherever your GitHub account can.</li>
            <li><strong>Sign-ins you make in the terminal,</strong> such as <code>gh auth login</code>, are different. They are kept in that note’s own files, and any command in the note can use them, the Assistant’s too. <code>gh auth logout</code> removes one.</li>
            <li><strong>Kept encrypted on your phone,</strong> with a key held by Android. If you are signed in to Pervestiga, our server has it too, encrypted (AES-256-GCM), for the cloud’s terminal.</li>
            <li><strong>Yours to revoke:</strong> disconnect in Settings, or on GitHub under Applications.</li>
            <li><strong>On Windows it never reaches us.</strong> The app keeps it on your computer, encrypted for your Windows account, and saves straight to GitHub. Your own git, if installed, keeps it too, for the terminal. The Assistant isn’t given it. Its commands there use the sign-ins of your own git, and it is told to push only when you ask.</li>
          </ul>
        </Topic>
      </Section>
      <Section title="Where code runs">
        <Topic title="The cloud machine">
          <p>Each account has its own, apart from everyone else’s. It ends about ten minutes after its last command, or two with a GPU, and never runs for more than a day. It can reach the whole internet.</p>
          <p>Our own keys are never on it, and neither is the GitHub key you gave Pervestiga. If you connected Hugging Face, that key is there as HF_TOKEN, as in your server runs.</p>
        </Topic>
        <Topic title="Code you run">
          <p>What runs on your device stays on it. Each server run gets an isolated machine that is deleted afterwards, and reaches only common dataset and package sites unless you ask for more. A run on your own Hugging Face account uses a machine there, with open internet access.</p>
        </Topic>
      </Section>
      <Section title="Encryption">
        <Topic title="In transit and at rest">
          <p>All traffic is encrypted (HTTPS). The database is encrypted on disk (AES-256). Passwords are kept only as a one-way hash.</p>
        </Topic>
      </Section>
      <Section title="Contact">
        <Topic title="Report a vulnerability">
          <p>Email abdulcosman01@gmail.com with steps to reproduce. Please don’t access others’ data or go public before it’s fixed. We reply within a few days.</p>
          <p>See also the <Link href="/privacy">privacy policy</Link>.</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
