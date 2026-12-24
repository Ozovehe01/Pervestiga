import { LegalPage, LimitsTable, Section, Topic } from "@/components/app/legal-page";
import { AI, GPU_RUNS } from "@/config/app";

export const metadata = { title: "Free plan" };

// What is free: the device first, then the servers' limits as a table, then what each covers.
export default function FreePage() {
  return (
    <LegalPage path="/free" title="Free plan" lead="What runs on your own device is free, without limits. Servers and the Assistant are free too, up to these limits, with no card.">
      <LimitsTable
        rows={[
          { what: "Notes, cells and the terminal on your phone or computer", limit: "Unlimited", refills: "—" },
          { what: "Server runs on a CPU", limit: "Unlimited, 3 at once", refills: "—" },
          { what: "GPU runs", limit: `${GPU_RUNS.perDay} a day`, refills: "After 24 hours" },
          { what: "Cloud machine for the terminal and the Assistant", limit: "Unlimited, up to 16 CPUs and 64 GB", refills: "—" },
          { what: "AI requests", limit: `${AI.perDay} a day`, refills: "After 24 hours" },
          { what: "AI credits", limit: `${AI.creditsPerMonth.toLocaleString("en")} a month`, refills: "On the 1st" },
          { what: "Data library", limit: "50 MB a file, 250 MB in all", refills: "—" },
        ]}
      />
      <p className="max-w-[42rem] text-[15px] leading-relaxed text-muted">Servers, the Assistant and the Data library are in the Android app. The Windows app works on your computer alone.</p>
      <Section title="What each covers">
        <Topic title="On your device">
          <p>As many notes, projects and runs as you like, and a terminal that installs and runs anything your device can.</p>
        </Topic>
        <Topic title="Server runs">
          <p>Python with any package, R, Julia, MATLAB, C, C++ and Fortran. Each run lasts up to an hour, or longer with a <code># timeout:</code> line, up to nearly a day. A GPU is picked when the code needs one, and each hour of it counts as one of the day’s {GPU_RUNS.perDay}.</p>
        </Topic>
        <Topic title="Cloud machine">
          <p>With a GPU, it runs for up to 12 hours at a time, and each hour counts as one GPU run.</p>
        </Topic>
        <Topic title="AI requests and credits">
          <p>Each step of the Assistant, fix or look at a figure is one request. A credit is one cent of what it cost. Haiku uses far fewer than Sonnet.</p>
        </Topic>
        <Topic title="Models">
          <p>Each hour: 60 lab refreshes, 10 download links, 20 gets and 20 pushes. A get copies up to 15 GB. Trying a model uses one GPU run.</p>
        </Topic>
        <Topic title="Your own Hugging Face account">
          <p>Optional, and the one thing that costs money. Hugging Face bills you for the minutes a run takes; Pervestiga adds nothing. You see the most it can cost, and say yes, before it starts.</p>
        </Topic>
        <Topic title="How the limits refill">
          <p>Requests and GPU runs come back 24 hours after you used them, credits on the 1st. Failed runs and requests aren’t counted. Settings → Usage shows where you stand.</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
