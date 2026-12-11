import { notFound } from "next/navigation";
import TaskView from "@/components/TaskView";
import { requireMember } from "@/lib/auth";
import { canEditFeedback, getTask, listMakers } from "@/lib/tasks";
import { asksOf, askTargets } from "@/lib/updateAsks";
import { canAskUpdate, canAssignTasks } from "@/lib/permissions";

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
  const people = head ? await listMakers(me) : [];
  // Ananya-style team lead: their check comes first
  const leadCheck = Boolean(task.with_lead && (task.lead_ids || []).includes(me.id));
  const asker = canAskUpdate(me);
  const asks = asksOf(task.events);
  const ask = {
    targets: asker && task.status !== "done" ? await askTargets(task, me.id) : [],
    list: asker ? asks : [],
    mine: task.status === "done" ? null : asks.find((a) => a.to === me.id && !a.reply) || null,
  };
  return <TaskView task={task} head={head} mine={mine} leadCheck={leadCheck} ask={ask} admin={me.role === "admin"} people={people} editFeedback={canEditFeedback(me, task)} />;
}
