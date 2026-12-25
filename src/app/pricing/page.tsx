import { LegalPage, LimitsTable, Section, Topic } from "@/components/app/legal-page";
import { AI, GPU_RUNS } from "@/config/app";

export const metadata = { title: "Pricing", description: "Pervestiga is free: everything on your own device without limits, and servers and AI up to a daily limit. No credit card." };

// What is free: the device first, then the servers' limits as a table, then what each covers.
export default function PricingPage() {
  return (
    <LegalPage path="/pricing" title="Pricing" lead="Pervestiga is free. What runs on your own device has no limits; the servers and the Assistant are free up to the limits below. No credit card.">
      <LimitsTable
        rows={[
          { what: "Notes, cells and the terminal on your phone or computer", limit: "Unlimited", resets: "—" },
          { what: "Server runs on a CPU", limit: "Unlimited, 3 at once", resets: "—" },
          { what: "GPU runs", limit: `${GPU_RUNS.perDay} a day`, resets: "After 24 hours" },
          { what: "Cloud machine for the terminal and the Assistant", limit: "Unlimited, up to 16 CPUs and 64 GB", resets: "—" },
          { what: "AI requests", limit: `${AI.perDay} a day`, resets: "After 24 hours" },
          { what: "AI credits", limit: `${AI.creditsPerMonth.toLocaleString("en")} a month`, resets: "On the 1st" },
          { what: "Data library", limit: "50 MB a file, 250 MB in all", resets: "—" },
        ]}
      />
      <p className="max-w-[42rem] text-[15px] leading-relaxed text-muted">The Android app has all of these. The Windows app has notes, cells, the terminal, the Assistant, server runs, Pervestiga cloud, sharing and saving to GitHub.</p>
      <Section title="What’s included">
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
          <p>Each step the Assistant takes, each fix and each look at a figure is one request. A credit is one cent of what it cost us; Haiku uses far fewer than Sonnet.</p>
        </Topic>
        <Topic title="Models">
          <p>Each hour: 60 lab refreshes, 10 download links, 20 gets and 20 pushes. A get copies up to 15 GB. Trying a model uses one GPU run.</p>
        </Topic>
        <Topic title="Your own Hugging Face account">
          <p>Optional, and the only thing here that costs money. Hugging Face bills you for the minutes a run takes, and Pervestiga adds nothing. You see the most a run can cost and agree to it before it starts.</p>
        </Topic>
        <Topic title="When limits reset">
          <p>Requests and GPU runs come back 24 hours after you used them, credits on the 1st. Failed runs and requests aren’t counted. Settings → Usage shows where you stand.</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
