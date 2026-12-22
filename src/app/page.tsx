import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { NoteList } from "@/components/notes/note-list";
import { SiteFooter } from "@/components/app/site-footer";
import { Strike } from "@/components/ui/strike";
import { Tour } from "@/components/app/tour";
import { StaticCode } from "@/components/code/static-code";
import { ButtonLink, IconDownload, Logo, TextLink } from "@/components/ui";
import { AI, ANDROID_APK_URL, GPU_RUNS } from "@/config/app";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app/app-shell";
import { currentAccount, isSignedIn } from "@/lib/server/account";

/** What else is in the app, after the tour's one experiment. */
const REST: readonly { name: string; text: string }[] = [
  { name: "Runs", text: "End a cell with log(accuracy=acc) and every run joins a table and a chart. Tick two to see what changed." },
  { name: "Research map", text: "Notes, sub-notes and attempts drawn as one map, by what led to what." },
  { name: "Figures", text: "Every plot from every note, searchable. Save one as PNG, JPG, WebP, SVG or PDF." },
  { name: "Data", text: "Search Hugging Face, Zenodo, OpenML, Harvard Dataverse and figshare at once. A cell opens what you keep by its name." },
  { name: "Models", text: "Find a model on Hugging Face, train it, try it with a prompt, and push it back." },
  { name: "Languages", text: "Python and R in the browser. C, C++, Fortran, Julia and MATLAB on a server." },
  { name: "Sharing", text: "Share by username or link, with or without the code. Export as a Jupyter notebook, a web page or Markdown." },
  { name: "Android", text: "The same notes in a real Android app, offline too. It can work in a folder on your phone." },
];

const TRAIN = readFileSync(join(process.cwd(), "scripts/tour/train.py"), "utf8").trimEnd().split("\n");
/** The file from where the attempt is set: what each one changes, and what it prints. */
const FIRST = TRAIN.findIndex((l) => l.startsWith("sizes, lr"));

// Home: the list for signed-in users; for everyone else, the product: a promise, one experiment followed
// through the app's own parts (components/app/tour.tsx), what else there is, and one way to start.
export default async function Home() {
  if (await isSignedIn()) {
    // The signed-in home is the app: in its frame (the sidebar, the phone's tab bar, the account), as
    // every page under (app) is through its layout.
    const account = await currentAccount();
    if (!account) redirect("/login");
    if (!account.username) redirect("/welcome");
    return (
      <AppShell username={account.username}>
        <NoteList />
      </AppShell>
    );
  }
  return (
    <div className="overflow-x-clip">
      {/* The first screen is one strike: it comes down past the words and leaves its mark around them. */}
      <div className="relative isolate">
        <Strike />
        <div className="mx-auto w-full max-w-[1400px] px-5 lg:px-10">
          <header className="flex h-16 items-center justify-between">
            <span data-insulator>
              <Logo />
            </span>
            <nav aria-label="Site" data-insulator className="flex items-center gap-5">
              <TextLink href="#tour" className="max-sm:hidden">Tour</TextLink>
              <TextLink href="/guide">Guide</TextLink>
              <TextLink href="/android" className="max-sm:hidden">Android</TextLink>
              <TextLink href="/login" strong>Sign in</TextLink>
            </nav>
          </header>
          <section className="pb-20 pt-[clamp(3rem,8vh,7rem)] lg:pb-28">
            <h1 data-insulator data-stands className="mighty text-[clamp(3rem,min(10.2vw,14.6vh),9.25rem)] leading-[0.9] tracking-[-0.05em]">
              Run the
              <br />
              experiment.
              <br />
              Keep what
              <br />
              happened.
            </h1>
            <p data-insulator className="mt-10 max-w-[33rem] text-[17px] leading-relaxed text-muted lg:text-[19px]">
              Write what you expect, run your code in the browser or on a GPU, and keep every run, figure and result in one note. Ask the Assistant to do the work, and the Referee reviews it.
            </p>
            <nav aria-label="Account" data-insulator className="mt-9 flex flex-col items-stretch gap-3 sm:w-fit sm:flex-row sm:items-center">
              <ButtonLink href="/login?mode=signup">Start free</ButtonLink>
              {/* Always the newest build (ANDROID_APK_URL). */}
              <ButtonLink href={ANDROID_APK_URL} download variant="soft">
                <IconDownload className="size-[18px]" />
                Download for Android
              </ButtonLink>
            </nav>
            <p data-insulator className="mt-5 text-[13px] text-faint sm:w-fit">No card. {AI.perDay} AI requests and {GPU_RUNS.perDay} GPU runs a day. <Link href="/android" className="underline underline-offset-4 hover:text-muted">How to install on Android</Link></p>
          </section>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1400px] px-5 lg:px-10">
        <main>
          <section id="tour" aria-labelledby="tour-title" className="scroll-mt-8 pt-16 lg:pt-24">
            <h2 id="tour-title" className="sr-only">One experiment, from the question to the result</h2>
            <Tour code={<StaticCode code={TRAIN.slice(FIRST).join("\n")} first={FIRST + 1} language="python" label="train.py, from where the attempt is set" />} />
            <p className="mt-2 pl-9 text-[13px] leading-relaxed text-faint lg:pl-20">The code, the scores and the training are from a real run. The conversation was written for this page.</p>
          </section>

          <section aria-labelledby="rest" className="mt-28 lg:mt-44">
            <h2 id="rest" className="mighty max-w-[14ch] text-[38px] leading-[0.98] lg:text-[64px]">Everything around the experiment.</h2>
            <dl className="mt-10 lg:mt-14">
              {REST.map((r) => (
                <div key={r.name} className="grid gap-x-16 gap-y-1.5 border-t border-line py-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:py-6">
                  <dt className="mighty text-[22px] leading-tight lg:text-[28px]">{r.name}</dt>
                  <dd className="text-[15px] leading-relaxed text-muted lg:text-[16px]">{r.text}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="start" className="mt-28 border-t border-line pb-24 pt-16 lg:mt-40 lg:pb-32 lg:pt-24">
            <h2 id="start" className="mighty max-w-[12ch] text-[clamp(2.75rem,8vw,7rem)] leading-[0.92] tracking-[-0.045em]">What will you find out?</h2>
            <ButtonLink href="/login?mode=signup" className="mt-10 w-full sm:w-auto">Start free</ButtonLink>
          </section>
        </main>

        <SiteFooter />
      </div>
    </div>
  );
}
