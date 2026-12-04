import LeadBotPage from "@/components/LeadBotPage";

export const metadata = { title: "LinkedIn leads" };

export default function LinkedinBotPage({ searchParams }) {
  return <LeadBotPage bot="linkedin" title="LinkedIn leads" sub="People on LinkedIn asking for an agency, a website or marketing — the bot finds them, you make them leads." searchParams={searchParams} />;
}
