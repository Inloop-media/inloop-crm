import { notFound } from "next/navigation";
import TaskView from "@/components/TaskView";
import { requireMember } from "@/lib/auth";
import { canEditFeedback, getTask, listMakers, productionPeople } from "@/lib/tasks";
import { asksOf, askTargets } from "@/lib/updateAsks";
import { canAskUpdate, canAssignTasks, canReopenTask, canReviewTask, reviewRights } from "@/lib/permissions";
import { listCampaigns } from "@/lib/campaigns";

export async function generateMetadata({ params }) {
  const { id } = await params;
  const me = await requireMember();
  const t = await getTask(me, id);
  return { title: t ? t.title : "Task" };
}

export default async function TaskPage({ params }) {
  const { id } = await params;
  const me = await requireMember();
  const task = await getTask(me, id);
  if (!task) notFound();
  const head = canAssignTasks(me);
  const mine = task.assignee_id === me.id;
  const [people, crew, allCampaigns] = await Promise.all([head ? listMakers(me) : [], head && !["shoot", "posting"].includes(task.kind) ? productionPeople() : [], listCampaigns()]);
  const campaigns = allCampaigns.filter((c) => c.brand_id === task.brand_id);
  // Ananya-style team lead: their check comes first
  const leadCheck = Boolean(task.with_lead && (task.lead_ids || []).includes(me.id));
  const asker = canAskUpdate(me);
  const asks = asksOf(task.events);
  // Production is the middle step on a post that needs a shoot: asking them goes on their shoot task, to them
  const production = (task.raws || [])
    .filter((r) => r.assignee?.id && r.assignee.id !== me.id && r.status !== "done")
    .map((r) => ({ id: r.assignee.id, name: r.assignee.name, role: "Production — shoot", taskId: r.id }));
  const onTask = asker && task.status !== "done" ? await askTargets(task, me.id) : [];
  const ask = {
    targets: asker && task.status !== "done" ? [...onTask, ...production.filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i && !onTask.some((t) => t.id === p.id))] : [],
    list: asker ? asks : [],
    mine: task.status === "done" ? null : asks.find((a) => a.to === me.id && !a.reply) || null,
  };
  return <TaskView task={task} head={head} mine={mine} leadCheck={leadCheck} ask={ask} admin={me.role === "admin"} people={people} editFeedback={canEditFeedback(me, task)} crew={crew} canReopen={canReopenTask(me, task)} canReview={canReviewTask(me, task)} rights={reviewRights(me)} campaigns={campaigns} />;
}
