import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SiteFooter } from "@/components/app/site-footer";
import { ButtonLink, Logo, TextLink } from "@/components/ui";
import { EXAMPLES } from "@/lib/examples";

export const metadata: Metadata = {
  title: "Examples · Pervestiga",
  description: "Real notes the Assistant worked through and the Referee checked against published results. Open any of them, code and runs included.",
};

// Real notes, open to anyone: what was asked, what it reached, and the published standard it was held to.
export default function Examples() {
  return (
    <div className="overflow-x-clip">
      <div className="mx-auto w-full max-w-[1240px] px-5 lg:px-10">
        <header className="flex h-16 items-center justify-between">
          <Logo />
          <nav aria-label="Site" className="flex items-center gap-5">
            <TextLink href="/#tour" className="max-sm:hidden">Tour</TextLink>
            <TextLink href="/guide" className="max-sm:hidden">Guide</TextLink>
            <TextLink href="/login" strong>Sign in</TextLink>
          </nav>
        </header>

        <main className="pb-8">
          <section className="max-w-[46rem] pt-10 lg:pt-16">
            <p className="eyebrow">Examples</p>
            <h1 className="mt-3 font-display text-[36px] font-normal leading-[1.06] tracking-[-0.022em] sm:text-[46px] lg:text-[56px]">
              Real experiments, start to finish.
            </h1>
            <p className="mt-5 text-[16px] leading-relaxed text-muted lg:text-[18px]">
              The Assistant did the work; the Referee checked it against published results. Open one to read the code, runs and figures, or copy it to your account.
            </p>
          </section>

          <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:mt-16 lg:grid-cols-3">
            {EXAMPLES.map((e) => (
              <li key={e.id}>
                <Link
                  href={`/s/${e.token}`}
                  className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line transition-shadow hover:shadow-float focus-visible:shadow-float"
                >
                  <div className="aspect-[16/9] overflow-hidden border-b border-line bg-raise">
                    {e.headline ? (
                      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                        <p className="font-display text-[40px] leading-none tracking-[-0.02em] text-fg tabular-nums">{e.headline.value}</p>
                        <p className="mt-3 text-[13px] text-muted">{e.headline.label}</p>
                      </div>
                    ) : (
                      <Image src={e.image} alt={e.alt} width={1200} height={675} sizes="(min-width: 1024px) 380px, (min-width: 640px) 46vw, 92vw" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex flex-wrap gap-1.5">
                      {e.tags.map((t) => (
                        <span key={t} className="rounded-full border border-line px-2 py-0.5 text-[11.5px] text-muted">{t}</span>
                      ))}
                    </div>
                    <h2 className="mt-3 text-[17px] font-medium leading-snug text-fg">{e.title}</h2>
                    <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{e.task}</p>
                    <dl className="mt-4 space-y-2.5 border-t border-line pt-4 text-[13.5px] leading-relaxed">
                      <div>
                        <dt className="text-faint">Result</dt>
                        <dd className="text-fg">{e.result}</dd>
                      </div>
                      <div>
                        <dt className="text-faint">Held to</dt>
                        <dd className="text-muted">{e.standard}</dd>
                      </div>
                    </dl>
                    <div className="mt-auto flex items-center justify-between pt-5 text-[13px]">
                      <span className="text-muted">Referee <span className="font-medium text-fg">{e.score}</span>/100</span>
                      <span className="font-medium text-fg group-hover:underline">Open the note →</span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          <p className="mt-8 max-w-[46rem] text-[12.5px] leading-relaxed text-faint">
            Scores are the Referee’s, out of 100; it accepts a note at 85 with no blocking problem. Datasets are public. The notes are shown as they ran, read-only.
          </p>

          <section aria-labelledby="start" className="mt-20 border-t border-line py-16 text-center lg:py-20">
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
