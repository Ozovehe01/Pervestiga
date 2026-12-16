import Link from "next/link";
import { LegalPage, Section, Topic } from "@/components/app/legal-page";
import { ANDROID_APK_32_URL, ANDROID_APK_URL, GPU_RUNS } from "@/config/app";

export const metadata = { title: "Guide" };

// Getting started, one folder per topic: its one-line summary is the gist; open it for the how.
export default function GuidePage() {
  return (
    <LegalPage path="/guide" title="Guide" lead="One note per experiment: what you expect, the code, and what happened.">
      <Section title="Basics">
        <Topic title="Write a note">
          <p>Write your question. Add a code cell with what you expect above it, and run it. Write what happened below, then mark the note Successful or Failed.</p>
          <ul>
            <li><kbd>Shift+Enter</kbd> runs a cell. <strong>Run all</strong> stops at the first failure.</li>
            <li>Pin, Move, Export and Delete are at the end of every note.</li>
            <li>Deleted notes wait 30 days in <strong>Recently deleted</strong>.</li>
          </ul>
        </Topic>
        <Topic title="Where code runs">
          <p>Python and R run in your browser, free. PyTorch, TensorFlow, Julia, MATLAB, C, C++ and Fortran go to the server by themselves, with a GPU when needed.</p>
          <ul>
            <li><strong>Length:</strong> up to an hour. Ask for more with <code>#&nbsp;timeout:&nbsp;6h</code>, up to nearly a day.</li>
            <li><strong>GPU:</strong> {GPU_RUNS.perDay} runs a day; each hour counts as one. Pick a bigger one with <code>#&nbsp;gpu:&nbsp;H100</code>, <code>A100-80GB</code> or <code>L40S</code>.</li>
            <li><strong>Lab:</strong> files saved in <code>/lab</code> stay for your next runs.</li>
          </ul>
        </Topic>
      </Section>
      <Section title="Data and results">
        <Topic title="Your data">
          <p>Upload a file, paste its address, or search Hugging Face, Zenodo, OpenML, Dataverse and figshare on the <strong>Data</strong> page. Any cell opens it by name: <code>pd.read_csv(&quot;iris.csv&quot;)</code>.</p>
          <p>Keep data a cell built with <code>save_data(&quot;clean.csv&quot;)</code>. Limits: 50 MB a file, 250 MB in all.</p>
        </Topic>
        <Topic title="Models">
          <p>Search Hugging Face on the <strong>Models</strong> page. <strong>Get</strong> copies a model into your lab; <strong>Copy code</strong> loads it straight from Hugging Face.</p>
          <p>Train in a server cell and save under <code>/lab</code>. The cell shows the loss curve live. Then load, download, try or push the model to your Hugging Face account.</p>
          <p>For gated or private models and datasets, tap <strong>Connect Hugging Face</strong> on the Data page.</p>
        </Topic>
        <Topic title="Track runs and find figures">
          <p>End a cell with <code>log(accuracy=acc, lr=lr)</code> and each run joins the note&apos;s <strong>Runs</strong> table. <strong>Figures</strong> gathers every plot from all your notes.</p>
        </Topic>
      </Section>
      <Section title="AI">
        <Topic title="The assistant">
          <p>Ask about your note, or ask it to do the work: write and run code, find datasets and models, read your figures. Typed or spoken.</p>
          <ul>
            <li><strong>Clear instructions</strong> (&ldquo;run cell 2&rdquo;) it just does.</li>
            <li><strong>New work</strong> it proposes first: a plan, a GPU budget and what you asked for. Nothing starts until you say go.</li>
            <li><strong>Decisions</strong> that are yours, it asks with options to pick (press 1 to 4).</li>
            <li><strong>Limits:</strong> runs past the budget are refused. Stop ends it; Undo reverses it. Other notes change only when you tap <strong>Apply</strong>.</li>
          </ul>
        </Topic>
        <Topic title="The Referee">
          <p>A second AI that reviews serious work. It first looks up the standard to beat for your task, with sources.</p>
          <p>Before the assistant can finish, every figure and report you asked for must be in the note. The Referee then grades the output and passes it at 85 out of 100. Otherwise it sends it back; after three tries, it tells you what&apos;s missing.</p>
        </Topic>
        <Topic title="Assistant memory">
          <p>Each experiment keeps an <strong>Assistant memory</strong> sub-note: what worked, what failed, and the standard to beat. The assistant reads it every time. Edit or delete anything in it.</p>
        </Topic>
        <Topic title="Fix">
          <p>When a cell fails, <strong>Suggest a fix</strong> shows the change side by side. Nothing changes until you accept it.</p>
        </Topic>
        <Topic title="Models & free backup (GLM 5.3)">
          <p>Pick <strong>Sonnet</strong> (default), <strong>Haiku</strong> (faster, fewer credits), or <strong>GLM 5.3</strong> under the chat box or in <strong>Settings → AI</strong>.</p>
          <p>Tap <strong>Connect</strong> on <strong>OpenRouter (GLM 5.3 Free)</strong> in <strong>Settings → AI</strong> to authorize a free OpenRouter account in one click. GLM 5.3 uses zero Pervestiga credits, and automatically steps in if your daily/monthly credits run out or Claude is temporarily unavailable (with Nemotron 3 Ultra / Super VL and OpenRouter&apos;s free router as backup if busy).</p>
        </Topic>
      </Section>
      <Section title="Connect and share">
        <Topic title="Link your experiments">
          <p>Link notes with [[ ]], nest them, or start a <strong>New attempt</strong> from one. The <strong>Research map</strong> shows how they connect: hollow is unmarked, filled worked, red failed.</p>
        </Topic>
        <Topic title="Share a note">
          <p>Tap <strong>Share</strong>. Add people by username or make a link anyone can open. Stop sharing ends it at once.</p>
        </Topic>
        <Topic title="Android and export">
          <p>The Android app has the same notes and works offline. Get <a href={ANDROID_APK_URL} className="underline underline-offset-4">pervestiga.apk</a> (or <a href={ANDROID_APK_32_URL} className="underline underline-offset-4">the 32-bit one</a>; Android 8+). <strong>Export</strong> gives a Jupyter notebook, web page or Markdown.</p>
        </Topic>
      </Section>
      <Section title="Help">
        <Topic title="Keyboard shortcuts">
          <ul>
            <li><kbd>Shift+Enter</kbd> or <kbd>Ctrl/⌘+Enter</kbd>: run the cell you&apos;re in.</li>
            <li><kbd>Ctrl/⌘+S</kbd>: save now (notes save by themselves too).</li>
            <li><kbd>/</kbd>: search your notes, on the notes list.</li>
            <li>In a cell: <kbd>Ctrl/⌘+F</kbd> find and replace, <kbd>Tab</kbd> accept a suggestion, <kbd>Alt+click</kbd> another cursor; in Python, <kbd>F12</kbd> or <kbd>Ctrl/⌘+click</kbd> go to a definition, <kbd>F2</kbd> rename.</li>
            <li>Assistant: <kbd>Enter</kbd> sends, <kbd>Shift+Enter</kbd> a new line; <kbd>1</kbd> to <kbd>4</kbd> pick an option of its question, <kbd>Esc</kbd> hides it.</li>
            <li>Research map: <kbd>+</kbd> and <kbd>−</kbd> zoom, <kbd>0</kbd> fits every note.</li>
          </ul>
        </Topic>
        <Topic title="Help and contact">
          <p>Email abdulcosman01@gmail.com with what you did and what happened. We reply within a few days. Security issues: see <Link href="/security#report-a-problem">Security</Link>.</p>
          <p>To delete your account: <strong>Settings → Delete account</strong>.</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
