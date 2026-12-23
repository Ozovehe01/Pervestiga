import { LegalPage, LimitsTable, Section, Topic } from "@/components/app/legal-page";
import { AI, GPU_RUNS } from "@/config/app";

export const metadata = { title: "Free plan" };

// What's free: the limits first, as a table; then what each covers, one topic each.
export default function FreePage() {
  return (
    <LegalPage path="/free" title="Free plan" lead="Everything Pervestiga provides is free, with no card.">
      <LimitsTable
        rows={[
          { what: "Notes, projects and browser runs", limit: "Unlimited", refills: "—" },
          { what: "Server runs on a CPU", limit: "Unlimited, 3 at once", refills: "—" },
          { what: "GPU runs", limit: `${GPU_RUNS.perDay} a day`, refills: "Rolling 24 hours" },
          { what: "Cloud computer (Terminal and Assistant), CPU", limit: "Unlimited, up to 16 CPUs and 64 GB", refills: "—" },
          { what: "Cloud computer with a GPU", limit: "1 GPU run an hour, up to 12 hours at a time", refills: "—" },
          { what: "Length of a server run", limit: "1 hour by default, up to nearly a day", refills: "—" },
          { what: "Runs on your own Hugging Face account", limit: "You pay Hugging Face", refills: "—" },
          { what: "AI requests (Assistant steps, Fix)", limit: `${AI.perDay} a day`, refills: "Rolling 24 hours" },
          { what: "AI credits", limit: `${AI.creditsPerMonth.toLocaleString("en")} a month`, refills: "On the 1st" },
          { what: "Data library", limit: "50 MB a file, 250 MB in all", refills: "—" },
        ]}
      />
      <Section title="What each covers">
        <Topic title="Notes and projects">
          <p>As many notes and projects as you like, the research map, and export to Jupyter, a web page or Markdown.</p>
        </Topic>
        <Topic title="Runs in your browser">
          <p>Python with NumPy, pandas, scikit-learn and matplotlib, and R with the tidyverse, run in your browser (or on your phone in the Android app).</p>
        </Topic>
        <Topic title="Runs on the server">
          <p>Python, R, Julia, MATLAB, C, C++ and Fortran, with any package. Up to 3 at once.</p>
          <p>Each run lasts up to an hour, or longer with a <code># timeout:</code> line (the Assistant sets it), up to nearly a day. A GPU is picked when the code needs one; each GPU hour counts as one of the day&apos;s {GPU_RUNS.perDay}. CPU runs aren&apos;t counted.</p>
        </Topic>
        <Topic title="Runs on your own Hugging Face account">
          <p>Optional, and the one thing that costs money. Hugging Face bills you for the minutes a run takes; Pervestiga adds nothing. You see the most it can cost, and say yes, before it starts.</p>
        </Topic>
        <Topic title="Models">
          <p>Searching Hugging Face is unlimited. Each hour: 60 lab refreshes, 10 download links, 20 gets and 20 pushes.</p>
          <p>A get copies up to 15 GB within 5 minutes. Trying a model uses one GPU run.</p>
        </Topic>
        <Topic title="AI: Fix and the assistant">
          <p>Each assistant step, Fix or look at a figure is one request: {AI.perDay} a day.</p>
          <p>A credit is one cent of what the request cost: {AI.creditsPerMonth.toLocaleString("en")} a month. Haiku uses far fewer than Sonnet, so it goes further.</p>
        </Topic>
        <Topic title="Finding related notes">
          <p>Search by meaning runs inside Pervestiga&apos;s database, not on the AI, so it never counts.</p>
        </Topic>
        <Topic title="How the limits refill">
          <p>Failed runs and requests aren&apos;t counted. Requests and GPU runs refill over a rolling 24 hours; credits on the 1st. See where you stand in Settings → Usage.</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
