import { Glance, LegalPage, Section, Topic } from "@/components/app/legal-page";

export const metadata = { title: "Privacy policy", description: "What Pervestiga stores, what it never sees, which services handle it, and how to take it with you or delete it." };

// What Pervestiga stores and why: the answer up front, then each topic in full.
export default function PrivacyPage() {
  return (
    <LegalPage path="/privacy" title="Privacy policy" updated="25 December 2026" lead="Your notes stay on your phone or computer unless you save them to Pervestiga cloud. We never sell your data.">
      <Glance
        items={[
          { value: "No ads", label: "and no tracking or analytics" },
          { value: "Never sold", label: "your data, to anyone" },
          { value: "EU", label: "where notes are stored" },
          { value: "30 days", label: "to restore a deleted note" },
        ]}
      />
      <Section title="What we collect">
        <Topic title="The Windows app">
          <p>It works without an account, and then nothing about you or your notes reaches us. If you sign in and run a cell in the cloud, we get that cell’s code and what it printed and made. The app deletes our copy of the output once it is saved on your computer. If you use the Assistant, each request brings us what it reads of the note and its folder, to pass on to our AI provider; the conversation is kept on your computer, not by us. If you save a note to Pervestiga cloud, we keep its text, cells and results in your account until you delete them; the files in its data folder aren’t sent. If you save a note to GitHub, it goes there straight from your computer, and your GitHub sign-in stays on your computer.</p>
          <p>While it is open, it asks GitHub for a newer version and downloads it. You can turn the download off in Settings. Python and the packages you install come from their own sites. Like any site you visit, those see your internet address.</p>
        </Topic>
        <Topic title="The Android app">
          <p>It works without an account, and then nothing about you or your notes reaches us. If you sign in, the same holds as on Windows: we get the code of the cells you run in the cloud, what the Assistant reads for each request, and the notes you save to Pervestiga cloud. For any other note, the conversation is kept on your phone, and our copy of a cloud run’s output is cleared once the app has saved it.</p>
          <p>Notes that were in your account before the version of 25 December 2026 stay in Pervestiga cloud until you take them out.</p>
        </Topic>
        <Topic title="Your account">
          <p>Only if you have one. The apps use it only for Pervestiga cloud and the Assistant.</p>
          <ul>
            <li><strong>Account:</strong> your email and username. With Google sign-in, also your Google name.</li>
            <li><strong>Your work:</strong> the notes you save to Pervestiga cloud, with their code (and the exact code of each run), run output and projects, the Runs table and your Data library files. Only you can read them.</li>
            <li><strong>Hugging Face key</strong>, if you connect it: encrypted, never shown again, used only for your requests.</li>
            <li><strong>Permission to run on your Hugging Face account</strong>, if you allow it: kept apart from that key, encrypted the same way, used only to start, follow and stop your runs.</li>
            <li><strong>GitHub key</strong>, if you connect it on Android while signed in to Pervestiga, so the cloud can use it too: encrypted, with your GitHub username and the repositories you said yes to. Used only to open and save repositories when you or the Assistant ask.</li>
            <li><strong>The Assistant’s files:</strong> what it makes on a note’s cloud machine, kept with your lab files so that it is there next time.</li>
            <li><strong>Usage counts:</strong> how many AI requests and server runs, and their credit cost. Never what was in them. See them in Settings → Usage.</li>
            <li><strong>Search index</strong> of those notes, so the Assistant can find related ones. Only you can search it.</li>
            <li><strong>Assistant records</strong> for a note in the cloud, on Android: its plans and whether you approved them, what you asked for and whether it was delivered, short descriptions of figures it looked at, and the note’s Assistant memory.</li>
          </ul>
          <p>Nothing else.</p>
        </Topic>
        <Topic title="Cookies">
          <p>Reading this site sets none. Signing in here sets only the cookies that keep you signed in. No advertising, tracking or analytics.</p>
        </Topic>
      </Section>
      <Section title="How we use it">
        <Topic title="To run your account">
          <p>To sign you in, send account emails and save your work. No ads, no selling.</p>
          <p>Speech is turned into text on your device. We only get the text.</p>
        </Topic>
        <Topic title="AI">
          <ul>
            <li><strong>What is sent:</strong> only what a request needs: the note, its figures, or another of your notes when the request calls for it.</li>
            <li><strong>Files on your phone:</strong> from a folder you chose, or from anywhere on the phone if you allowed the terminal all your files. Only the files a request reads are sent. Programs you run in the terminal follow their own privacy terms: an AI coding tool, for example, sends what it reads to its provider under your account. Pervestiga keeps no copy unless you add one to your Data library; what the Assistant read stays in the chat like the rest of it.</li>
            <li><strong>Files on your computer:</strong> those in the note’s folder that a request needs. It asks you before it opens any other.</li>
            <li><strong>Its commands:</strong> what they print, and the files it reads with them, wherever they run.</li>
            <li><strong>When:</strong> only for a request you made: a message to the Assistant, or Suggest a fix.</li>
            <li><strong>Training:</strong> Anthropic doesn’t train its models on it.</li>
            <li><strong>Web searches:</strong> the Referee searches the public web with words written from your task.</li>
          </ul>
        </Topic>
      </Section>
      <Section title="Who we share it with">
        <Topic title="Services">
          <p>Only these services, which run Pervestiga or which you connect:</p>
          <ul>
            <li><strong>Supabase:</strong> database and sign-in</li>
            <li><strong>Vercel:</strong> hosting</li>
            <li><strong>Google:</strong> sends account emails</li>
            <li><strong>Modal:</strong> runs your server code and the cloud machine</li>
            <li><strong>GitHub</strong>, if you connect it: the folders you save and the repositories you open</li>
            <li><strong>Anthropic:</strong> our AI provider (see AI below)</li>
            <li><strong>Hugging Face</strong>, if you connect it: downloads, and models you get or push. If you run a cell on your own account there, its code, links to the data files it opens and your Hugging Face key go to that run, and Hugging Face keeps its own record of it</li>
            <li><strong>OpenAlex, arXiv and Europe PMC:</strong> the words of a paper search, not who searched</li>
          </ul>
        </Topic>
        <Topic title="People you share a note with">
          <p>Everything is private to your account. When you share a note, the people you add can read it, or anyone with the link if you choose that. No one can change it.</p>
          <p>Shared pages show your username and aren’t in search engines unless you allow it. Stop sharing ends access at once. We count a link’s views, nothing about who.</p>
        </Topic>
        <Topic title="Countries">
          <p>Your notes and account are stored in Ireland. Vercel, Modal, Anthropic and Google may process data in the US and elsewhere, only to do what you asked.</p>
        </Topic>
      </Section>
      <Section title="How long we keep it">
        <Topic title="Retention">
          <ul>
            <li><strong>Account and notes:</strong> until you delete them.</li>
            <li><strong>Assistant chat on a note in the cloud, on Android:</strong> 30 days, then a short summary until you clear it.</li>
            <li><strong>An Assistant request in progress:</strong> until it ends, so it can keep going when you close the app. Your sign-in is never stored with it.</li>
            <li><strong>AI request counts:</strong> until the month after next.</li>
            <li><strong>Search index, figure notes, plans:</strong> removed with the note.</li>
          </ul>
        </Topic>
        <Topic title="Deleting your data">
          <p>A deleted note waits 30 days in Recently deleted, then goes for good. Delete now removes it at once.</p>
          <p>To delete your account, open <strong>Settings → Delete account</strong> in the app, or <a href="/account">your account</a> here. Everything in it goes, right away and for good.</p>
          <p>Can’t sign in? Email abdulcosman01@gmail.com from the account’s address and we’ll delete it.</p>
        </Topic>
      </Section>
      <Section title="Your rights">
        <Topic title="Access, correction and complaints">
          <p>Change anything you wrote in the app at any time. Export, at the end of a note, gives you a copy of it. <a href="/account">Your account</a> here gives you a copy of everything: notes, code, results and data files.</p>
          <p>For a correction, or to object to a use, email abdulcosman01@gmail.com. We answer within 30 days. You can also complain to your data protection authority.</p>
        </Topic>
        <Topic title="Children">
          <p>Pervestiga isn’t for anyone under 13 (or your country’s minimum age). If a child has an account, email us and we’ll delete it.</p>
        </Topic>
      </Section>
      <Section title="Contact">
        <Topic title="Changes to this policy">
          <p>The date at the top shows the latest version. We’ll email you before a change to what we do with your data.</p>
        </Topic>
        <Topic title="Contact us">
          <p>Pervestiga Labs runs Pervestiga and is responsible for your data. For anything about it, email abdulcosman01@gmail.com.</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
