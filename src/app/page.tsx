import Link from "next/link";
import { ReliefPlace, ReliefRun, ReliefStage } from "@/components/app/relief";
import { SiteFooter } from "@/components/app/site-footer";
import { SiteHeader } from "@/components/app/site-header";
import { ButtonLink, IconDownload } from "@/components/ui";
import { ANDROID_APK_URL, WINDOWS_URL } from "@/config/app";

/** What both apps do, a sentence each. */
const PARTS = [
  { name: "The whole experiment", text: "Write what you expect before a run and what happened after it. The code and its figures stay beside it. Failed ideas are kept too." },
  { name: "Your own device", text: "Python runs on your phone or computer, and your notes open without a connection." },
  { name: "A real terminal", text: "Install and run any other program right beside your cells." },
  { name: "Plain files", text: "On Windows each note is a folder that your editor, git or an AI coding tool can open. Android also saves every note as Markdown. Export as a Jupyter notebook, a web page or Markdown." },
  { name: "An assistant that shows its plan", text: "Describe an experiment. It proposes how to do it, runs the code once you agree, and a second AI checks the result." },
  { name: "A GPU when you need one", text: "Work that is too heavy for your device runs in the cloud: training on a GPU, or code in R, Julia, MATLAB, C, C++ or Fortran." },
] as const;

/** What only the Android app has. */
const ANDROID_PARTS = [
  { name: "Yours to share", text: "Save to your own GitHub, or share a read-only link that anyone can open in a browser." },
] as const;

/** What is sent from each app, and where. */
const LEAVES = [
  { what: "Your notes", windows: "Stay on your computer, unless you sync them", android: "Stay on your phone, with a private copy in your account" },
  { what: "Python", windows: "Runs on your computer", android: "Runs on your phone" },
  { what: "GPU work and other languages", windows: "Run in the cloud, on a machine that is deleted afterwards", android: "Run in the cloud, on a machine that is deleted afterwards" },
  { what: "The Assistant", windows: "Sends Anthropic only what an answer needs", android: "Sends Anthropic only what an answer needs" },
  { what: "An account", windows: "Only for the Assistant, the cloud and sync", android: "Needed" },
] as const;

const APPS = [
  { name: "Android", href: ANDROID_APK_URL, needs: "Requires Android 8 or later", page: "/android" },
  { name: "Windows", href: WINDOWS_URL, needs: "Requires Windows 10 or later, 64-bit", page: "/windows" },
] as const;

const TITLE = "mighty text-[30px] leading-[1.02] lg:text-[44px]";
/** A row of the lists: a name, what is said of it, and a fact or an action at the end, on the page's own columns. */
const ROW = "grid gap-x-6 gap-y-2 border-t border-line py-6 lg:grid-cols-12 lg:py-7";

function Part({ name, text }: { name: string; text: string }) {
  return (
    <div className={ROW}>
      <dt className="text-[19px] font-semibold leading-snug tracking-[-0.01em] lg:col-span-4">{name}</dt>
      <dd className="max-w-[36rem] text-[16px] leading-relaxed text-muted lg:col-span-6">{text}</dd>
    </div>
  );
}

/** The app as it looks, in the page's own theme: the whole window, and on a phone its note alone, large enough to read. */
function Screen({ theme, className }: { theme: "light" | "dark"; className: string }) {
  return (
    <picture className={className}>
      <source media="(max-width: 639px)" srcSet={`/app/note-${theme}-phone.webp`} width={1178} height={1800} />
      <img
        src={`/app/note-${theme}.webp`}
        width={2480}
        height={1892}
        loading="lazy"
        alt="A note in Pervestiga: the question, what was expected, the code, its scores and figures, and what was found, with a terminal beside it in the same folder."
        className="h-auto w-full"
      />
    </picture>
  );
}

// The front page: what Pervestiga is, how it looks, what is in it, what leaves the device, and the downloads.
export default function Home() {
  return (
    <>
      <ReliefStage>
        <SiteHeader />
        <main id="main" className="wrap grid lg:grid-cols-12 lg:gap-x-6">
          <h1 className="mighty pt-8 text-[min(12.2vw,72px)] leading-[0.95] lg:col-span-12 lg:pb-11 lg:pt-14 lg:text-[clamp(56px,5.7vw,88px)]">
            A lab <br className="lg:hidden" />
            notebook <br />
            on your own <br />
            device.
          </h1>
          <div className="pt-6 lg:order-3 lg:col-span-5 lg:pt-11">
            <p className="max-w-[31rem] text-[17px] leading-relaxed text-muted lg:text-[19px] lg:leading-[1.55]">Write what you expect, run the code and keep what happened. On your phone or computer, with or without a connection.</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              {/* The one for the device in hand leads. */}
              <ButtonLink href={ANDROID_APK_URL} download className="pointer-fine:order-2 pointer-fine:text-fg pointer-fine:[--edge:var(--line)] pointer-fine:[--face:var(--tint)] pointer-fine:hover:[--edge:var(--faint)]">
                <IconDownload />
                Download for Android
              </ButtonLink>
              <ButtonLink href={WINDOWS_URL} download className="pointer-coarse:text-fg pointer-coarse:[--edge:var(--line)] pointer-coarse:[--face:var(--tint)]">
                <IconDownload />
                Download for Windows
              </ButtonLink>
            </div>
          </div>
          {/* The coil's place. On a wide screen its edge runs out between the title and the text. */}
          <div className="relative h-[calc(var(--r)*2.1)] [--r:min(32vw,190px)] lg:order-2 lg:col-span-12 lg:h-0 lg:[--r:clamp(210px,21.5vw,340px)]">
            <ReliefPlace className="left-1/2 top-[calc(var(--r)*1.05)] h-(--r) lg:left-auto lg:right-[calc(var(--r)*0.95)] lg:top-0" />
            <noscript>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/relief.svg" alt="" className="absolute left-[calc(50%-var(--r)*1.333)] top-[calc(var(--r)*-0.2)] w-[calc(var(--r)*2.667)] max-w-none lg:left-auto lg:right-[calc(var(--r)*-0.383)] lg:top-[calc(var(--r)*-1.253)]" />
            </noscript>
          </div>
          <ReliefRun className="pb-14 lg:order-4 lg:col-span-4 lg:col-start-9 lg:pb-24 lg:pt-[calc(clamp(210px,21.5vw,340px)*1.06)]" />
        </main>
      </ReliefStage>

      <div className="wrap">
        {/* On a phone the picture has the screen's full width. */}
        <figure>
          <div className="border-y border-line max-sm:-mx-5 sm:border">
            <Screen theme="dark" className="hidden dark:block" />
            <Screen theme="light" className="block dark:hidden" />
          </div>
          <figcaption className="mt-3 text-[13px] text-muted">An example note. The code, the scores and the figure are from a real run.</figcaption>
        </figure>

        <section aria-labelledby="what" className="pt-24 lg:pt-36">
          <h2 id="what" className={TITLE}>What it does</h2>
          <dl className="mt-10 border-b border-line lg:mt-14">
            {PARTS.map((p) => <Part key={p.name} {...p} />)}
          </dl>
          <h3 className="mt-14 text-[22px] font-semibold tracking-[-0.01em] lg:mt-20 lg:text-[26px]">Also on Android</h3>
          <dl className="mt-6 border-b border-line lg:mt-8">
            {ANDROID_PARTS.map((p) => <Part key={p.name} {...p} />)}
          </dl>
        </section>

        <section aria-labelledby="leaves" className="pt-24 lg:pt-36">
          <h2 id="leaves" className={TITLE}>What leaves your device</h2>
          <table className="mt-10 w-full table-fixed border-collapse border-b border-line text-left text-[16px] leading-relaxed lg:mt-14">
            <thead className="max-lg:sr-only">
              <tr className="text-[13px] text-muted">
                <th scope="col" className="w-[calc((100%+24px)/3)] pb-3 font-medium"><span className="sr-only">What</span></th>
                <th scope="col" className="w-[calc((100%+24px)/3)] pb-3 font-medium">Windows</th>
                <th scope="col" className="pb-3 font-medium">Android</th>
              </tr>
            </thead>
            <tbody>
              {LEAVES.map((l) => (
                <tr key={l.what} className="border-t border-line align-top max-lg:block max-lg:py-5">
                  <th scope="row" className="font-semibold max-lg:block max-lg:pb-1.5 max-lg:text-[19px] lg:py-5 lg:pr-6">{l.what}</th>
                  {(["windows", "android"] as const).map((on) => (
                    <td key={on} className="text-muted max-lg:grid max-lg:grid-cols-[5.5rem_1fr] lg:py-5 lg:pr-6">
                      <span aria-hidden className="text-faint lg:hidden">{on === "windows" ? "Windows" : "Android"}</span>
                      {l[on]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-5 max-w-[42rem] text-[15px] leading-relaxed text-muted">
            More in <Link href="/security" className="link">Security</Link> and <Link href="/privacy" className="link">Privacy</Link>.
          </p>
        </section>

        <section id="download" aria-labelledby="get" className="scroll-mt-6 pb-24 pt-24 lg:pb-36 lg:pt-36">
          <h2 id="get" className={TITLE}>Download Pervestiga</h2>
          <p className="mt-4 text-[16px] leading-relaxed text-muted">Free for Android and Windows.</p>
          <ul className="mt-10 border-b border-line lg:mt-14">
            {APPS.map((a) => (
              <li key={a.name} className={`${ROW} items-center`}>
                <h3 className="text-[19px] font-semibold leading-snug tracking-[-0.01em] lg:col-span-4">{a.name}</h3>
                <p className="text-[16px] leading-relaxed text-muted lg:col-span-5">
                  {a.needs}. <Link href={a.page} aria-label={`Installation guide for ${a.name}`} className="link">Installation guide</Link>
                </p>
                <p className="mt-3 lg:col-span-3 lg:mt-0 lg:text-right">
                  <ButtonLink href={a.href} download aria-label={`Download for ${a.name}`} className="max-sm:w-full">
                    <IconDownload />
                    Download
                  </ButtonLink>
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <SiteFooter />
    </>
  );
}
