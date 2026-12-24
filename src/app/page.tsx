import Link from "next/link";
import { SiteFooter } from "@/components/app/site-footer";
import { ButtonLink, IconDownload, Logo, TextLink } from "@/components/ui";
import { ANDROID_APK_URL, APP_SIZE, WINDOWS_URL } from "@/config/app";

/** What it does, each in a sentence or two. `only` names the one app that has it, while the other doesn't. */
const PARTS: readonly { name: string; text: string; only?: string }[] = [
  { name: "Notes", text: "Write what you expect above a cell and what happened below it. The code, the output and the figures stay between them." },
  { name: "Your own device", text: "Python runs on your phone or computer, offline too. On Windows, each note is a folder of plain files, and none of it is sent to us." },
  { name: "Terminal", text: "Install packages, use git and run any other command without leaving the note." },
  { name: "Servers and GPUs", only: "Android", text: "PyTorch, R, Julia, MATLAB, C, C++ and Fortran run on a server, with a GPU when the code needs one." },
  { name: "Assistant", only: "Android", text: "Ask for an experiment. It proposes a plan, then writes the code and runs it. A second AI, the Referee, reviews the result." },
  { name: "Sharing", only: "Android", text: "Send a note by username or link. Export as a Jupyter notebook, a web page or Markdown." },
];

const LINK = "underline underline-offset-4 hover:text-fg";

/** The app as it looks, in the page's own theme: the whole window, and on a phone its note alone, large enough to read. */
function Screen({ theme, className }: { theme: "light" | "dark"; className: string }) {
  return (
    <picture className={className}>
      <source media="(max-width: 639px)" srcSet={`/app/note-${theme}-phone.webp`} width={1194} height={1990} />
      <img
        src={`/app/note-${theme}.webp`}
        width={2400}
        height={1712}
        loading="lazy"
        alt="A note in Pervestiga: the question, what was expected, the code, its scores and figure, and what was found, with a terminal beside it."
        className="h-auto w-full"
      />
    </picture>
  );
}

// The front page: what Pervestiga is, how it looks, what it does, and the downloads. The notebook itself is the app.
export default function Home() {
  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 lg:px-10">
      <header className="flex h-16 items-center justify-between">
        <Logo />
        <nav aria-label="Site" className="flex items-center gap-5">
          <TextLink href="/guide">Guide</TextLink>
          <TextLink href="#download" strong>Get the app</TextLink>
        </nav>
      </header>

      <main>
        <section className="grid gap-x-16 gap-y-7 pb-12 pt-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:pb-14 lg:pt-20">
          <h1 className="mighty text-[38px] leading-[1.02] lg:text-[60px]">A research notebook that runs your code.</h1>
          <div>
            <p className="max-w-[34rem] text-[17px] leading-relaxed text-muted">Write what you expect, run the experiment, and keep the code, the figures and the result in one note.</p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <ButtonLink href={ANDROID_APK_URL} download>
                <IconDownload className="size-[18px]" />
                Download for Android
              </ButtonLink>
              <ButtonLink href={WINDOWS_URL} download variant="soft">
                <IconDownload className="size-[18px]" />
                Download for Windows
              </ButtonLink>
            </div>
          </div>
        </section>

        {/* On a phone the picture has the screen's full width. */}
        <figure>
          <div className="border-y border-line max-sm:-mx-5 sm:border">
            <Screen theme="dark" className="hidden dark:block" />
            <Screen theme="light" className="block dark:hidden" />
          </div>
          <figcaption className="mt-3 text-[13px] text-faint">A note in the Windows app. The code, the scores and the figure are from a real run.</figcaption>
        </figure>

        <section aria-labelledby="what" className="pt-20 lg:pt-28">
          <h2 id="what" className="mighty text-[26px] leading-tight lg:text-[32px]">What it does</h2>
          <dl className="mt-8 grid gap-x-12 gap-y-9 sm:grid-cols-2 lg:mt-10 lg:grid-cols-3 lg:gap-y-12">
            {PARTS.map((p) => (
              <div key={p.name}>
                <dt className="text-[17px] font-semibold leading-snug">
                  {p.name}
                  {p.only && <span className="ml-2 text-[13px] font-normal text-faint">{p.only}</span>}
                </dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-muted">{p.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="download" aria-labelledby="get" className="scroll-mt-6 pb-20 pt-20 lg:pb-28 lg:pt-28">
          <h2 id="get" className="mighty text-[26px] leading-tight lg:text-[32px]">Download</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">Free, no card. Mac and Linux come later.</p>
          <div className="mt-8 grid gap-x-12 gap-y-8 border-t border-line pt-8 sm:grid-cols-2">
            {[
              { name: "Android", href: ANDROID_APK_URL, needs: `Android 8 or later, about ${APP_SIZE.android}.`, page: "/android" },
              { name: "Windows", href: WINDOWS_URL, needs: `Windows 10 or 11 (64-bit), about ${APP_SIZE.windows}. No account.`, page: "/windows" },
            ].map((a) => (
              <div key={a.name}>
                <h3 className="text-[17px] font-semibold leading-snug">{a.name}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{a.needs}</p>
                <p className="mt-3 flex gap-6 text-[15px]">
                  <Link href={a.href} download aria-label={`Download for ${a.name}`} className={LINK}>Download</Link>
                  <Link href={a.page} className={`${LINK} text-muted`}>How to install it</Link>
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
