import Link from "next/link";
import { Keys, LegalPage, Section, Steps, Topic } from "@/components/app/legal-page";
import { GPU_RUNS } from "@/config/app";

export const metadata = { title: "Guide", description: "How to use Pervestiga: notes, cells and the terminal, on Android and Windows." };

// How to use it: what is the same in both apps, then what each has of its own.
export default function GuidePage() {
  return (
    <LegalPage path="/guide" title="Guide" lead="One note for each experiment: what you expect, the code, and what happened.">
      <Section title="Get started">
        <Topic title="Get the app">
          <p>For <Link href="/android">Android</Link> or <Link href="/windows">Windows</Link>. Both work without an account. You sign up only for Pervestiga cloud and the Assistant.</p>
          <p>If you used Pervestiga in a browser: sign in to the app with the same account, and your notes are in it. <Link href="/account">Your account</Link> gives you a copy of everything.</p>
        </Topic>
        <Topic title="Write a note">
          <Steps>
            <p>Write your question.</p>
            <p>Add a cell, and say above it what you expect.</p>
            <p>Run it.</p>
            <p>Say below it what happened, then mark the note Successful or Failed.</p>
          </Steps>
        </Topic>
        <Topic title="Run a cell">
          <p>Cells run Python on your device. The line down a cell’s side is its last run: green worked, red failed, blue is running, dashed means that the code changed since.</p>
          <p>Once you have run a cell in a note, its results keep up: change a cell’s code, or a file that it uses, and the cell runs again by itself, even when another program made the change. This happens on your device only, never in the cloud. Auto run turns it off for a note.</p>
          <p>Jupyter’s commands work as they do there: <code>!git clone …</code>, <code>%pip install …</code>, <code>%timeit</code>, and a whole <code>%%bash</code> cell on Android. Any other command belongs in the terminal, and the cell offers to run it there.</p>
        </Topic>
      </Section>

      <Section title="On Windows">
        <Topic title="A note is a folder">
          <p>Your notes are in <code>Pervestiga</code>, in your user folder. In each note’s folder:</p>
          <ul>
            <li><code>note.md</code>: its title and text</li>
            <li><code>cells</code>: a file for each cell</li>
            <li><code>data</code>: its data. Drop files on the note to add them</li>
            <li><code>results</code>: what each cell’s last run printed and made</li>
            <li><code>.venv</code>: its own Python and packages</li>
            <li>a folder for each of its sub-notes, with the same things in it</li>
          </ul>
          <p>Any program can work there, such as your editor, git or an AI coding tool. What it changes shows in the note.</p>
          <p>To make a sub-note, choose <strong>New sub-note</strong> in the note’s menu or at its end, or put one note’s folder inside another’s. If you delete a note, its sub-notes stay.</p>
        </Topic>
        <Topic title="The terminal beside the note">
          <p>It is PowerShell, open in the note’s folder with the note’s own Python. What you <code>pip install</code> there, its cells can import.</p>
        </Topic>
        <Topic title="Arrange the window">
          <p>Drag the line between two panels to resize them, or push it to the edge to close one. The notes list, the note, the terminal and the Assistant each have a button that closes them and one that opens them again. What runs in a closed panel goes on.</p>
        </Topic>
        <Topic title="The Assistant beside the note">
          <p>Choose <strong>Assistant</strong> at the top of the note. It runs its commands in the note’s folder, in PowerShell.</p>
          <ul>
            <li><strong>Before it runs a command or a cell</strong> on your computer, you see it and choose. <strong>Always run in this note</strong> stops the question there. A file outside the note’s folder it asks for every time.</li>
            <li><strong>A program that needs you</strong>, such as a sign-in, opens in a tab of the terminal, where you can type too.</li>
            <li><strong>Undo</strong> puts back the note and the files in its folder. What a command did elsewhere on your computer, or in a sub-note’s folder, stays.</li>
            <li><strong>To tell it something for good</strong>, choose <strong>Edit what it remembers</strong> in its menu. It is <code>AGENTS.md</code> in the note’s folder.</li>
            <li><strong>If you close the app</strong> while it works, it goes on when you open the note again within 6 hours.</li>
          </ul>
        </Topic>
        <Topic title="Run a cell in the cloud">
          <p>Open the cell’s menu and choose <strong>Run in cloud</strong>. Pick a machine and a time limit; you see what the run counts as before it starts. It goes on if you close the app, and its results are in the note when you come back.</p>
        </Topic>
        <Topic title="Save a note to Pervestiga cloud">
          <p>Sign up, then choose <strong>Save to cloud</strong> at the top of it. The cloud keeps your projects and notes as you have them, and it is free for now. If the same text was changed on two devices, both versions are kept: the other one becomes a note marked “Conflicted copy”. When you stop saving it there, the note stays on your computer and you choose whether to delete it from the cloud.</p>
        </Topic>
        <Topic title="Share a note">
          <p>Choose <strong>Share</strong> at the top of it. Add people by username, or choose <strong>Anyone with the link</strong> and copy the link. Readers open it from Pervestiga cloud, so the note is saved there first. They can’t change it, and <strong>Stop sharing</strong> ends it at once.</p>
        </Topic>
        <Topic title="Save a note to GitHub">
          <p>Choose <strong>Save to GitHub…</strong> in the note’s menu, connect GitHub on its own page and name a repository; a new one is made if it isn’t there. The note’s folder goes straight from your computer to GitHub, so you need no Pervestiga account.</p>
          <p>Packages, password and key files such as <code>.env</code>, and files over 100 MB are left out. If the same lines changed on GitHub and here, nothing is sent and you’re told.</p>
        </Topic>
        <Topic title="Export a note">
          <p>Choose <strong>Export…</strong> in the note’s menu: a Jupyter notebook, a web page, or Markdown with its files. Each has the note’s figures and results in it.</p>
        </Topic>
        <Topic title="Keyboard shortcuts">
          <Keys
            rows={[
              { keys: "Ctrl Enter", does: "Run the cell" },
              { keys: "Shift Enter", does: "Run the cell and go on to the next" },
              { keys: "Alt Enter", does: "Run the cell and add one below" },
              { keys: "Ctrl N", does: "Start a note" },
              { keys: "Ctrl Shift F", does: "Search your notes" },
              { keys: "Ctrl F", does: "Find in the cell" },
              { keys: "Ctrl `", does: "Go to the terminal, and back" },
              { keys: "Ctrl Shift I", does: "Open or close the Assistant" },
            ]}
          />
        </Topic>
      </Section>

      <Section title="On Android">
        <Topic title="Your notes as files">
          <p>Your notes are on the phone and open offline. Each has a folder in <code>Documents/Pervestiga</code>, with its code, data and results, and it stays there if you uninstall the app. The app keeps these folders up to date from its own copy, so change files in the app or its terminal, not there.</p>
          <p>A sub-note’s folder is inside its note’s. <strong>New sub-note</strong> is at the end of a note. If you delete a note, its sub-notes stay.</p>
          <p><strong>Save to cloud</strong>, under a note’s title, keeps its text, cells and results in Pervestiga cloud too, and the same on your other devices. <strong>Settings</strong> can save them all. The files in a note’s data folder stay on your phone.</p>
        </Topic>
        <Topic title="Where code runs">
          <p>Python runs on your phone, offline, with NumPy, pandas, SciPy, scikit-learn and matplotlib. PyTorch, TensorFlow, R, Julia, MATLAB, C, C++ and Fortran run in the cloud, with a GPU when the code needs one. Before a cell goes there, you see the machine, the time limit and what the run counts as, and choose.</p>
          <ul>
            <li><strong>Leaving:</strong> a cell keeps running when you leave the note or the app, with a notification that can stop it.</li>
            <li><strong>Length:</strong> up to an hour. Ask for more with <code># timeout: 6h</code>, up to nearly a day.</li>
            <li><strong>GPU:</strong> {GPU_RUNS.perDay} runs a day; each hour counts as one. Pick a bigger one with <code># gpu: H100</code>, <code>A100-80GB</code> or <code>L40S</code>.</li>
            <li><strong>Files:</strong> what a run saves in <code>/lab</code> stays for your next runs.</li>
            <li><strong>To choose for good:</strong> <strong>Where it runs</strong>, in a cell’s menu, keeps the machine and the time limit in the cell. <strong>Don’t ask again</strong> turns the question off; <strong>Run in cloud…</strong> in the same menu always asks.</li>
          </ul>
          <p>A cloud run whose loss turns into NaN or infinity and stays that way is stopped. If the loss climbs, the GPU sits idle or the output goes quiet, the cell tells you.</p>
        </Topic>
        <Topic title="The terminal under the cells">
          <p>Run any command and install what you need. <strong>Phone</strong> is a Linux inside the app, in your phone’s own files. <strong>Cloud</strong> is a bigger machine with a folder for the note. Switch at the top.</p>
          <ul>
            <li><strong>Your files:</strong> Android asks you to allow it once. Then <code>ls</code> lists your folders, <code>cd Documents</code> goes into one and <code>open photo.jpg</code> opens a file in another app. The whole of it is at <code>/sdcard</code>. Changes made there can’t be undone.</li>
            <li><strong>Signing in:</strong> when a program needs your browser, its page opens by itself. Each note keeps its own sign-ins.</li>
            <li><strong>Local pages:</strong> a server you start on the phone, such as <code>python -m http.server</code>, gets a line with its address. <strong>Open page</strong> shows it over the app.</li>
            <li><strong>Keys:</strong> the rows above your keyboard have the ones it lacks. Tap <strong>ctrl</strong>, <strong>alt</strong> or <strong>shift</strong>, then the other key; tap it twice to hold it.</li>
            <li><strong>Tabs:</strong> <strong>+</strong> opens another terminal. Closing one stops what runs in it.</li>
            <li><strong>Leaving the app:</strong> a running command keeps going, with a notification that can stop it.</li>
          </ul>
        </Topic>
        <Topic title="The cloud machine">
          <p>Up to 16 CPUs and 64 GB of memory, for up to 24 hours, with no daily limit on CPU work. What you install and save there stays with the note.</p>
          <ul>
            <li><strong>GPU:</strong> put <code>gpu</code> in front, with a card and a time if you like: <code>gpu A100 2h python train.py</code>. Each hour counts as one GPU run. <code>gpu off</code> ends it.</li>
            <li><strong>A clean machine:</strong> <code>on test1 npm test</code> runs on a separate one, with the same files. <code>on test1 off</code> ends it.</li>
          </ul>
        </Topic>
        <Topic title="Data">
          <p>Upload a file, paste its address, or search Hugging Face, Zenodo, OpenML, Dataverse and figshare in <strong>Data</strong>. Any cell opens it by name: <code>pd.read_csv(&quot;iris.csv&quot;)</code>. Keep what a cell made with <code>save_data(&quot;clean.csv&quot;)</code>. Limits: 50 MB a file, 250 MB in all.</p>
        </Topic>
        <Topic title="Models">
          <p>Search Hugging Face in <strong>Models</strong>. <strong>Get</strong> copies a model into your lab; <strong>Copy code</strong> loads it straight from Hugging Face. Train in a server cell and save under <code>/lab</code>, then download, try or push the model.</p>
          <p>For gated or private ones, tap <strong>Connect Hugging Face</strong> in Data, under Sources.</p>
        </Topic>
        <Topic title="Compare runs">
          <ul>
            <li><strong>Runs:</strong> end a cell with <code>log(accuracy=acc, lr=lr)</code> and each run joins the note’s table.</li>
            <li><strong>Attempts:</strong> <strong>New attempt</strong> copies a note to try one change. The family shows as a tree, each with its score against the note it came from.</li>
            <li><strong>Code that ran:</strong> every run keeps its exact code. Open it from the cell’s menu to compare or put it back.</li>
            <li><strong>Figures</strong> gathers every plot from all your notes. <strong>Research map</strong> shows how notes linked with <code className="whitespace-nowrap">[[ ]]</code> connect.</li>
          </ul>
        </Topic>
        <Topic title="GitHub">
          <p>Tap <strong>Connect GitHub</strong> in Settings and enter the code it shows on GitHub’s page. It then works in every note and terminal. In the Assistant’s ⋮ menu, <strong>GitHub</strong> opens a repository to work on, or saves a note’s files or a phone folder to one. Without connecting it, <code>gh auth login</code> in a terminal signs in for that note alone.</p>
          <p>Password and key files such as <code>.env</code> are left out. If the same lines changed on GitHub and here, nothing is sent and you’re told.</p>
        </Topic>
        <Topic title="Share or export a note">
          <p><strong>Share</strong> adds people by username, or makes a link anyone can open in a browser. Stop sharing ends it at once. <strong>Export</strong>, at the end of a note, gives a Jupyter notebook, a web page or Markdown. What you download goes to your phone’s <code>Download</code> folder.</p>
        </Topic>
        <Topic title="Use your own Hugging Face account">
          <p>Python cells can also run on Hugging Face’s machines, billed to you by Hugging Face. Add credit there, then tap <strong>Allow</strong> beside <strong>Runs on your own account</strong>, in Data under Sources, and pick it in <strong>Where it runs</strong>. You see the most a run can cost before it starts.</p>
        </Topic>
      </Section>

      <Section title="The Assistant">
        <Topic title="Ask the Assistant">
          <p>Ask about your note, or hand it the work: it writes and runs code, finds data, models and papers, and reads your figures.</p>
          <ul>
            <li><strong>A clear instruction</strong>, such as “run cell 2”, it carries out at once.</li>
            <li><strong>New work</strong> it proposes first, with a plan and a GPU budget. Nothing starts until you agree, and runs past the budget are refused.</li>
            <li><strong>To change its course</strong>, write to it while it works.</li>
            <li><strong>Stop</strong> ends it. <strong>Undo</strong> reverses it.</li>
          </ul>
          <p>On Android you can close the app: it keeps going for up to about an hour, then waits for you to open the note again.</p>
        </Topic>
        <Topic title="Let it use your phone’s files">
          <p>Tap <strong>Phone files</strong> under the chat box and choose a folder. It can then read, create and change files there, and <strong>Undo</strong> puts back what it changed. In Settings, <strong>Where the Assistant works</strong> keeps it to the cloud only. This is on Android; on Windows it has the note’s folder.</p>
        </Topic>
        <Topic title="The Referee">
          <p>A second AI that reviews serious work. It looks up the standard to beat, with sources, and passes the result at 85 out of 100. Otherwise it sends it back; after three tries, it tells you what’s missing.</p>
        </Topic>
        <Topic title="Assistant memory">
          <p>On Android, each experiment keeps a sub-note of what worked, what failed and the standard to beat. The Assistant reads it every time. Edit or delete anything in it.</p>
        </Topic>
        <Topic title="Fix a failed cell">
          <p>On Android, when a cell fails, <strong>Suggest a fix</strong> shows the change. Nothing changes until you accept it.</p>
        </Topic>
      </Section>

      <Section title="Help">
        <p>Email abdulcosman01@gmail.com with what you did and what happened. We reply within a few days. For a security problem, see <Link href="/security#report-a-vulnerability">Security</Link>.</p>
      </Section>
    </LegalPage>
  );
}
