import LeadBotPage from "@/components/LeadBotPage";

export const metadata = { title: "Reddit leads" };

export default function RedditBotPage({ searchParams }) {
  return <LeadBotPage bot="reddit" title="Reddit leads" sub="Founders and businesses on Reddit asking for an agency — the bot finds the posts, you reply and make them leads." searchParams={searchParams} />;
}
