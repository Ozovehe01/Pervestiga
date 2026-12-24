import { LegalPage, Section, Topic } from "@/components/app/legal-page";

export const metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <LegalPage path="/terms" title="Terms" updated="22 December 2026" lead="Pervestiga is run by Pervestiga Labs (“we”). By using it you agree to these terms.">
      <Section>
        <Topic title="Your content">
          <p>What you write and upload stays yours. You&apos;re responsible for it and for the code you run.</p>
        </Topic>
        <Topic title="Fair use">
          <p>Don&apos;t use Pervestiga to break the law, attack other systems, mine cryptocurrency, or overload the service. Accounts that do may be suspended.</p>
        </Topic>
        <Topic title="Your account">
          <p>You need to be 13 or older (or the minimum age in your country) to use Pervestiga. An account is for one person; keep your password to yourself.</p>
        </Topic>
        <Topic title="AI results">
          <p>The Assistant, the Referee and Fix are AI and can be wrong: code with bugs, a weak method, a mistaken number or a source misread. The Referee&apos;s review lowers that risk but doesn&apos;t remove it. Check results before you publish them or rely on them for decisions, especially in health, money or safety.</p>
        </Topic>
        <Topic title="Runs on your own Hugging Face account">
          <p>If you choose to run code on your own Hugging Face account, Hugging Face bills you under its own terms. We show the most a run should cost at its current prices before you agree; the bill is Hugging Face&apos;s.</p>
        </Topic>
        <Topic title="No warranty">
          <p>Pervestiga is provided as is. Keep your own copies of important work (Export gives you one, and your account page a copy of everything); we&apos;re not liable for lost data or downtime. Free limits and features may change.</p>
        </Topic>
        <Topic title="Liability">
          <p>As far as the law allows, Pervestiga Labs isn&apos;t liable for indirect or consequential losses (lost profits, data, results or opportunities), and our total liability for any claim is limited to the greater of what you paid us in the 12 months before it and US$100. Nothing here limits liability that the law doesn&apos;t allow to be limited.</p>
        </Topic>
        <Topic title="Ending">
          <p>You can stop using Pervestiga at any time and delete your account yourself (Settings, Delete account). We may suspend or close an account that breaks these terms, by email first unless the breach is serious or the law prevents it. If we ever shut Pervestiga down, we&apos;ll email you at least 30 days before, so you can export your work.</p>
        </Topic>
        <Topic title="Law">
          <p>These terms are governed by the laws of the Federal Republic of Nigeria, and disputes go to the courts of Nigeria. If the law where you live gives you the right to bring a claim in your own courts or under your own consumer law, these terms don&apos;t take that away.</p>
        </Topic>
        <Topic title="Changes and contact">
          <p>These terms may change; the date above shows the latest version.</p>
          <p>Contact: abdulcosman01@gmail.com</p>
        </Topic>
      </Section>
    </LegalPage>
  );
}
