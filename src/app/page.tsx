import Image from "next/image";
import Link from "next/link";
import { NoteList } from "@/components/notes/note-list";
import { SiteFooter } from "@/components/app/site-footer";
import { ScreenTour, type TourScreen } from "@/components/app/showcase";
import { ButtonLink, IconDownload, Logo, TextLink } from "@/components/ui";
import { AI, AI_MODEL_NAMES, ANDROID_APK_URL, GPU_RUNS } from "@/config/app";
import { EXAMPLES } from "@/lib/examples";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app/app-shell";
import { currentAccount, isSignedIn } from "@/lib/server/account";

// Three examples whose pictures are figures, for the landing; the rest are on /examples.
const FEATURED = ["t07", "t03", "t09"].flatMap((id) => EXAMPLES.filter((e) => e.id === id && e.image));

const shot = (name: string): Pick<TourScreen, "desktop" | "phone"> => ({ desktop: `/showcase/${name}.webp`, phone: `/showcase/${name}-phone.webp` });

/** The tour: the app's real screens (public/showcase/, scripts/capture-showcase.mjs), one per part of it. */
const SCREENS: readonly TourScreen[] = [
  { id: "assistant", label: "Assistant", title: "An assistant in every note", text: `Ask in words. It writes cells, runs them, reads the error when one fails and fixes the cause, finds real data and papers, and writes up the result. It keeps going if you leave the page, and Undo takes all of it back. ${Object.values(AI_MODEL_NAMES).join(" or ")}, chosen under the chat box.`, ...shot("note-assistant") },
  { id: "run", label: "Run", title: "Code, run and result together", text: "Python and R run in your browser. C, C++, Fortran, Julia, MATLAB and anything heavier go to a server, with a GPU when Python needs one, and keep going after you close the tab. Every table and figure is kept with the run, and so is the exact code.", ...shot("note-cell") },
  { id: "runs", label: "Experiment tracking", title: "Every run, side by side", text: "End a cell with log(accuracy=acc, lr=lr) and each run joins the note's Runs table and chart. Tick two to see what changed, or follow a whole line of attempts as a tree.", ...shot("note-runs") },
  { id: "models", label: "Models", title: "Find a model, train it, ship it", text: "Search Hugging Face and get a model into your lab. Train it in a cell and watch the loss fall as it runs. Try it with a prompt, then download it or push it to your Hugging Face.", ...shot("models") },
  { id: "data", label: "Data", title: "Real data from five platforms", text: "Search Hugging Face, Zenodo, OpenML, Harvard Dataverse and figshare at once, upload a file, or add one by its address. Any cell opens it by name; save_data() keeps what a cell downloads.", ...shot("data") },
  { id: "figures", label: "Figures", title: "Every figure in one place", text: "Plots, charts and animations from all your notes, searchable. Each opens at its cell and downloads as PNG, JPG, WebP, SVG or PDF.", ...shot("figures") },
  { id: "map", label: "Research map", title: "See how your work connects", text: "Links, sub-notes and new attempts, drawn as a map. Green dots worked, red ones failed, hollow ones aren't marked yet.", ...shot("map") },
  { id: "notes", label: "Notes", title: "One note per experiment", text: "Projects, pinned notes and search across titles, notes and code. Share a note by username or link, export it as a Jupyter notebook, web page or Markdown, and open the same notes on Android, offline too.", ...shot("notes") },
];

// Home: the list for signed-in users; for everyone else, the product: a promise, the app itself (real
// screens, not mock-ups), a tour of its parts, and one way to start.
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
      <div className="mx-auto w-full max-w-[1240px] px-5 lg:px-10">
        <header className="flex h-16 items-center justify-between">
          <Logo />
          <nav aria-label="Site" className="flex items-center gap-5">
            <TextLink href="#tour" className="max-sm:hidden">Tour</TextLink>
            <TextLink href="/examples">Examples</TextLink>
            <TextLink href="/guide" className="max-sm:hidden">Guide</TextLink>
            <TextLink href="/android" className="max-sm:hidden">Android</TextLink>
            <TextLink href="/login" strong>Sign in</TextLink>
          </nav>
        </header>

        <main>
          <section className="mx-auto max-w-[820px] pt-10 text-center lg:pt-16">
            <h1 className="font-display text-[40px] font-normal leading-[1.04] tracking-[-0.022em] sm:text-[52px] lg:text-[64px]">
              Run the experiment.
              <br />
              <span className="text-muted">Keep what happened.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-[38rem] text-[16px] leading-relaxed text-muted lg:text-[18px]">
              Write what you expect, run your code in the browser or on a GPU, and keep every run, figure and result in one note. Ask the Assistant to do the work, and the Referee reviews it.
            </p>
            <nav aria-label="Account" className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <ButtonLink href="/login?mode=signup" className="sm:w-auto">Start free</ButtonLink>
              {/* Always the newest build (ANDROID_APK_URL). */}
              <ButtonLink href={ANDROID_APK_URL} download variant="soft" className="sm:w-auto">
                <IconDownload className="size-[18px]" />
                Download for Android
              </ButtonLink>
            </nav>
            <p className="mt-4 text-[13px] text-faint">No card. {AI.perDay} AI requests and {GPU_RUNS.perDay} GPU runs a day. <Link href="/android" className="underline underline-offset-4 hover:text-muted">How to install on Android</Link></p>
          </section>

          <section id="tour" aria-labelledby="tour-title" className="scroll-mt-8 pt-24 lg:pt-32">
            <div className="max-w-[44rem]">
              <p className="eyebrow">Tour</p>
              <h2 id="tour-title" className="mt-3 font-display text-[32px] font-normal leading-[1.08] tracking-[-0.02em] lg:text-[44px]">Everything an experiment needs, in one note.</h2>
            </div>
            <div className="mt-10">
              <ScreenTour screens={SCREENS} />
            </div>
            <p className="mt-8 text-[12.5px] text-faint">Screens from the app, with a sample account.</p>
          </section>

          <section id="examples" aria-labelledby="examples-title" className="scroll-mt-8 pt-24 lg:pt-32">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-[44rem]">
                <p className="eyebrow">Examples</p>
                <h2 id="examples-title" className="mt-3 font-display text-[32px] font-normal leading-[1.08] tracking-[-0.02em] lg:text-[44px]">Real experiments, open to read.</h2>
                <p className="mt-4 text-[15px] leading-relaxed text-muted lg:text-[16px]">Worked through by the Assistant, checked by the Referee against published results.</p>
              </div>
              <TextLink href="/examples" strong className="shrink-0">All {EXAMPLES.length} examples →</TextLink>
            </div>
            <ul className="mt-10 grid gap-6 sm:grid-cols-3">
              {FEATURED.map((e) => (
                <li key={e.id}>
                  <Link href={`/s/${e.token}`} className="group block overflow-hidden rounded-2xl border border-line transition-shadow hover:shadow-float focus-visible:shadow-float">
                    <div className="aspect-[16/9] overflow-hidden border-b border-line">
                      <Image src={e.image!} alt={e.alt!} width={1200} height={675} sizes="(min-width: 640px) 31vw, 92vw" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" />
                    </div>
                    <div className="p-5">
                      <h3 className="text-[16px] font-medium text-fg">{e.title}</h3>
                      <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{e.result}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="start" className="mt-24 border-t border-line py-16 text-center lg:mt-28 lg:py-20">
            <h2 id="start" className="font-display text-[32px] font-normal leading-tight tracking-[-0.02em] lg:text-[42px]">Run your next experiment here.</h2>
            <p className="mt-3 text-[15px] text-muted">Free. No card. Web and Android.</p>
            <ButtonLink href="/login?mode=signup" className="mt-8 w-full sm:w-auto">Start free</ButtonLink>
          </section>
        </main>

        <SiteFooter />
      </div>
    </div>
  );
}
