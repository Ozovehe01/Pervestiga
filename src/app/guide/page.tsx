import Link from "next/link";
import { LegalPage, Section, Topic } from "@/components/app/legal-page";
import { GPU_RUNS } from "@/config/app";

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
            <li><strong>Choose yourself:</strong> <strong>Where it runs</strong>, in a cell&apos;s menu, picks the machine and the time limit, and shows what it costs first.</li>
          </ul>
          <p>A run on the server is watched. If its loss turns into NaN or infinity and stays that way, it&apos;s stopped. If the loss climbs, the GPU sits idle or the output goes quiet, the cell tells you.</p>
          <p>What a run prints is laid out for reading: tables as tables, each value beside its name, long logs folded. <strong>As printed</strong>, under the output, shows the exact text.</p>
        </Topic>
        <Topic title="Use your own Hugging Face account">
          <p>Python cells can also run on Hugging Face&apos;s machines, billed to you by Hugging Face. They don&apos;t use your GPU runs here.</p>
          <ul>
            <li><strong>Set up:</strong> add credit on Hugging Face, then tap <strong>Allow</strong> beside <strong>Runs on your own account</strong>, on the Data page under Sources.</li>
            <li><strong>Use it:</strong> pick <strong>Your Hugging Face account</strong> in <strong>Where it runs</strong>. You see the price and the most the run can cost, and it starts only when you say yes.</li>
            <li><strong>Not there:</strong> <code>/lab</code> storage and the Assistant, which can&apos;t start these runs. The cell&apos;s output and figures are saved as usual; other files are deleted when the run ends.</li>
          </ul>
        </Topic>
      </Section>
      <Section title="The Assistant's computer">
        <Topic title="In the cloud">
          <p>The Assistant has a Linux computer in the cloud, with a folder for each note. It works there when a job needs more than cells: it writes files, installs tools, runs tests and fixes what fails.</p>
          <p>Say what you want, and its answer shows each command, what it printed and the files it changed. The note&apos;s files stay for next time. <strong>Undo</strong> puts back the files a request changed.</p>
        </Topic>
        <Topic title="Terminal">
          <p>Tap <strong>Terminal</strong> under a note&apos;s cells. It&apos;s a real one: run any command, install anything, answer a program that asks. It works in the note&apos;s folder, with or without the Assistant, and nothing you type is held back.</p>
          <ul>
            <li><strong>Installs:</strong> what <code>pip</code> and <code>npm</code> install stays with the note, for its cells too. A tool that isn&apos;t there installs itself the first time you use it.</li>
            <li><strong>Same files:</strong> the Assistant works in the same folder, so each sees what the other did.</li>
            <li><strong>Signing in:</strong> when a program needs your browser, its page opens by itself, or a line offers it to tap. Each note keeps its own sign-ins, so another note asks you again.</li>
            <li><strong>GitHub:</strong> a note&apos;s folder starts empty, so git says there is no repository or remote. Copy one in with <code>git clone</code>, or tap <strong>GitHub</strong> in the Assistant&apos;s ⋮ menu and pick it.</li>
            <li><strong>Keys on a phone:</strong> the rows above your keyboard have the ones it lacks. Tap <strong>ctrl</strong>, <strong>alt</strong> or <strong>shift</strong>, then the other key; tap it twice to keep it held. <strong>•••</strong> has F1 to F12 and the signs.</li>
            <li><strong>Tabs:</strong> tap <strong>+</strong> for another terminal, and its name to go to it. Closing one stops what runs in it.</li>
            <li><strong>Cells:</strong> a cell runs Python. Jupyter&apos;s commands work as they do there: <code>!git clone …</code>, <code>%pip install …</code>, <code>%timeit</code>, a whole <code>%%bash</code> cell, and <code>pip install …</code> or <code>ls</code> alone in a cell. Any other command goes in the Terminal, and the cell offers to run it there.</li>
            <li><strong>Size:</strong> up to 16 CPUs and 64 GB of memory. CPU work has no daily limit; one machine runs for up to 24 hours.</li>
            <li><strong>GPU:</strong> put <code>gpu</code> in front, with a card and a time if you like: <code>gpu A100 2h python train.py</code>. It starts with a T4 for an hour, and each hour counts as one GPU run. <code>gpu off</code> ends it.</li>
            <li><strong>A clean machine:</strong> <code>on test1 npm test</code> runs on a separate one with installs of its own and the same files. <code>on test1 off</code> ends it.</li>
          </ul>
        </Topic>
        <Topic title="On your Android phone">
          <p>The Android app has a second computer, inside the phone. Tap <strong>Phone files</strong> and choose a folder: the Assistant edits your own files there and runs them.</p>
          <p><strong>Terminal</strong> opens in your phone&apos;s own files, or in the folder if you chose one. Switch it to <strong>Cloud</strong> for the note&apos;s cloud computer.</p>
          <ul>
            <li><strong>Your files:</strong> Android asks you to allow it the first time you use the terminal. Then <code>ls</code> lists your folders, <code>cd Documents</code> goes into one, <code>cat notes.txt</code> reads a file and <code>nano notes.txt</code> edits it. The whole of it is at <code>/sdcard</code>, which some programs show as <code>/mnt/phone</code>. Changes there can&apos;t be undone.</li>
            <li><strong>Claude Code:</strong> type <code>npm install -g @anthropic-ai/claude-code</code> once. Then go into a folder and type <code>claude</code>: it reads and edits the files there, as on a computer.</li>
            <li><strong>Projects:</strong> <code>git</code>, <code>npm</code> and <code>python</code> work in those folders too. Android allows no file names there with <code>: * ? &quot; &lt; &gt; |</code>.</li>
            <li><strong>Choose:</strong> Settings → <strong>Where the Assistant works</strong>: this phone and the cloud, or the cloud only.</li>
            <li><strong>A server</strong> you start on the phone, such as <code>python -m http.server</code>, gets a line with its address. <strong>Open page</strong> shows it over the app; close it and you&apos;re back in the terminal.</li>
            <li><strong>Heavy work</strong> belongs in the cloud. Android ends a command that uses too much memory or starts too many programs, and the terminal says so.</li>
            <li><strong>Leaving the app:</strong> a running command keeps going, with a notification that can stop it.</li>
          </ul>
        </Topic>
        <Topic title="GitHub">
          <p>Tap <strong>GitHub</strong> in the Assistant&apos;s ⋮ menu. Sign in on GitHub and choose which repositories Pervestiga may open; you come back to where you were. Then pick one and say what to do in it, or save what was made.</p>
          <ul>
            <li><strong>Saving again</strong> adds to what is there. If the same lines changed on GitHub and here, nothing is sent and you&apos;re told.</li>
            <li><strong>Left out:</strong> password and key files such as <code>.env</code>, and files over 100 MB. From the cloud, one save can send about 4 MB.</li>
            <li><strong>The Assistant</strong> can ask to save. It can only send to repositories you&apos;ve said yes to. What you run in the terminal yourself, such as <code>git push</code>, goes wherever your account may.</li>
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
        <Topic title="Compare attempts">
          <p><strong>New attempt</strong> copies a note so you can try one change. <strong>Attempts</strong> then shows the whole family as a tree, each with its change and its score against the note it came from.</p>
        </Topic>
        <Topic title="Go back to code that ran">
          <p>Every run keeps the exact code it ran. Open it from the cell&apos;s menu to see what changed since, or put it back.</p>
        </Topic>
      </Section>
      <Section title="AI">
        <Topic title="The assistant">
          <p>Ask about your note, or ask it to do the work: write and run code, find datasets and models, read your figures.</p>
          <ul>
            <li><strong>Clear instructions</strong> (&ldquo;run cell 2&rdquo;) it just does.</li>
            <li><strong>New work</strong> it proposes first: a plan, a GPU budget and what you asked for. Nothing starts until you say go.</li>
            <li><strong>Decisions</strong> that are yours, it asks with options to pick (press 1 to 4).</li>
            <li><strong>While it works</strong> it tells you what it found and what comes next. The commands and code stay folded; tap a line to see them.</li>
            <li><strong>To change its course</strong>, write to it: it reads your message after the step it&apos;s on, or at once with <strong>Read now</strong>.</li>
            <li><strong>By voice:</strong> tap the microphone and speak. Your words go in the box, to check and send.</li>
            <li><strong>Limits:</strong> runs past the budget are refused. Stop ends it; Undo reverses it. Other notes change only when you tap <strong>Apply</strong>.</li>
          </ul>
          <p>You can leave the page. It keeps going for up to about an hour, then waits for you to open the note again.</p>
        </Topic>
        <Topic title="Find papers">
          <p>Ask the assistant for papers on your question. It searches OpenAlex, arXiv and Europe PMC, and cites what it found with links. Retracted papers are marked.</p>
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
      </Section>
      <Section title="Connect and share">
        <Topic title="Link your experiments">
          <p>Link notes with [[ ]], nest them, or start a <strong>New attempt</strong> from one. The <strong>Research map</strong> shows how they connect: hollow is unmarked, filled worked, red failed.</p>
        </Topic>
        <Topic title="Share a note">
          <p>Tap <strong>Share</strong>. Add people by username or make a link anyone can open. Stop sharing ends it at once.</p>
        </Topic>
        <Topic title="Android and export">
          <p>The Android app has the same notes and works offline. <a href="/android" className="underline underline-offset-4">Download it here</a> (Android 8 or later). <strong>Export</strong> gives a Jupyter notebook, web page or Markdown.</p>
        </Topic>
        <Topic title="Files on your phone">
          <p>In the Android app, tap <strong>Phone files</strong> under the chat box and choose a folder. The assistant can then read, create and change files in it, and cells can open them. Undo puts back what it changed there. Your other files are in <code>/sdcard</code> in the phone&apos;s Terminal, if you allow it.</p>
          <p>You can also share a file to Pervestiga from any app.</p>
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
