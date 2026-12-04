import LeadBotPage from "@/components/LeadBotPage";

export const metadata = { title: "Meta ads leads" };

export default function MetaAdsBotPage({ searchParams }) {
  return (
    <LeadBotPage
      bot="meta"
      title="Meta ads leads"
      sub="Businesses running Facebook / Instagram ads right now (Meta Ad Library) — they're paying for marketing, so they need creatives. One card per business."
      searchParams={searchParams}
    />
  );
}
