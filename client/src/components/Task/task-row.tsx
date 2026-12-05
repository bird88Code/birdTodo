import * as React from 'react';
import { CalendarClock, Circle, Clock3, Flag, MoreHorizontal, Pencil, Pin, Trash2, Undo2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Task, Project } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { mutate } from '@/lib/offline';

export function statusTone(task: Task): string {
  if (task.status === 'done') return 'text-muted-foreground line-through';
  if (task.status === 'cancelled') return 'text-muted-foreground line-through';
  return '';
}

export function TaskRow({
  task,
  onChanged,
  showProject = false,
  projectName,
  dense = false,
}: {
  task: Task;
  onChanged: () => void;
  showProject?: boolean;
  projectName?: string;
  dense?: boolean;
}) {
  const { user, toast, bumpRefresh } = useApp();
  const navigate = useNavigate();
  const [busy, setBusy] = React.useState(false);
  // 勾选完成 / 改期后保留 6 秒的一键撤销（规格 §3.2：任务勾选与改期可撤回）
  const [undo, setUndo] = React.useState<{ mutate: () => Promise<unknown>; label: string } | null>(null);

  React.useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(timer);
  }, [undo]);

  const run = async (type: any, payload: any, label: string) => {
    if (!user) return;
    setBusy(true);
    try {
      const res = await mutate(user.id, {
        type,
        entityType: 'task',
        entityUid: task.uid,
        baseRevision: task.revision,
        payload,
        optimistic: { kind: 'task', snapshot: { ...task, ...payload } },
      });
      toast({
        title: res.queued ? `${label}（待同步）` : label,
        description: task.name,
        tone: res.queued ? 'default' : 'success',
      });
      onChanged();
      bumpRefresh();
      return res;
    } catch (err: any) {
      toast({ title: '操作失败', description: err?.message, tone: 'error' });
      return null;
    } finally {
      setBusy(false);
    }
  };

  /** 生成撤销动作：勾选完成→重新打开；改期/安排到今天/取消日期→恢复原排期 */
  const undoFor = (type: any, payload: any, label: string) => {
    if (type === 'task.transition' && payload.action === 'complete') {
      setUndo({
        label: `已完成「${task.name.slice(0, 12)}」`,
        mutate: () => run('task.transition', { uid: task.uid, action: 'reopen' }, '已撤销完成'),
      });
      return;
    }
    if (type === 'task.update' && 'start' in payload) {
      if (task.startDate === (payload.start ?? null)) return; // 日期没实际变化，不用撤
      setUndo({
        label: payload.start ? `已把排期改到 ${payload.start.slice(5)}` : '已取消日期',
        mutate: () => run('task.update', { uid: task.uid, start: task.startDate }, '已撤销改期'),
      });
    }
  };

  const runWithUndo = async (type: any, payload: any, label: string) => {
    undoFor(type, payload, label);
    await run(type, payload, label);
  };

  const toggle = () =>
    task.status === 'done'
      ? run('task.transition', { uid: task.uid, action: 'reopen', baseRevision: task.revision }, '已重新打开')
      : runWithUndo('task.transition', { uid: task.uid, action: 'complete', baseRevision: task.revision, cascadeSubtasks: true }, '已完成');

  const today = new Date().toISOString().slice(0, 10);
  const dueLabel = task.dueDate ? task.dueDate.slice(5) : null;
  const startLabel = task.startDate ? task.startDate.slice(5) : null;
  const isOverdue = task.isOverdue ?? Boolean(task.dueDate && task.dueDate < today && ['not_started', 'in_progress', 'waiting', 'planned', 'in_review'].includes(task.status));

  return (
    <div
      className={`group flex items-start gap-2.5 rounded-lg border border-transparent px-2 py-2 hover:border-border hover:bg-accent/40 ${
        dense ? '' : 'py-2.5'
      } ${busy ? 'opacity-60' : ''}`}
    >
      <Checkbox
        checked={task.status === 'done'}
        onCheckedChange={toggle}
        aria-label={task.status === 'done' ? `重新打开 ${task.name}` : `完成 ${task.name}`}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => navigate(`/task/${task.uid}`)}
          className={`block w-full text-left text-sm leading-snug line-clamp-2 ${statusTone(task)}`}
        >
          {task.name}
        </button>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          {showProject && projectName ? (
            <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5">{projectName}</span>
          ) : showProject && !task.projectUid ? (
            <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5">日常</span>
          ) : null}
          {startLabel ? (
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="size-3" />
              {startLabel}
              {task.startTime ? ` ${task.startTime}` : ''}
            </span>
          ) : null}
          {dueLabel ? (
            <span className={`inline-flex items-center gap-1 ${isOverdue ? 'text-destructive' : ''}`}>
              <Clock3 className="size-3" />
              截止 {dueLabel}
              {task.dueTime ? ` ${task.dueTime}` : ''}
              {isOverdue ? ' · 已逾期' : ''}
            </span>
          ) : null}
          {task.status === 'in_review' ? (
            <Badge variant="outline" className="h-4 px-1 text-[10px]">
              待验收
            </Badge>
          ) : null}
          {task.status === 'waiting' ? (
            <Badge variant="outline" className="h-4 px-1 text-[10px]">
              等待
            </Badge>
          ) : null}
          {task.recurrence?.type && task.recurrence.type !== 'none' ? (
            <span className="inline-flex items-center gap-1">
              <Undo2 className="size-3" />
              重复
            </span>
          ) : null}
          {task.priority === 'high' ? <Flag className="size-3 text-destructive" /> : null}
          {task.tags?.map((tag) => (
            <button
              key={tag}
              type="button"
              className="rounded bg-muted px-1.5 py-0.5 hover:bg-accent"
              onClick={() => navigate(`/tasks?tag=${encodeURIComponent(tag)}`)}
            >
              #{tag}
            </button>
          ))}
          {undo ? (
            <button
              type="button"
              onClick={() => {
                setUndo(null);
                void undo.mutate();
              }}
              className="ml-auto inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] text-foreground hover:bg-accent"
            >
              <Undo2 className="size-3" /> 撤销（{undo.label}）
            </button>
          ) : null}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7 opacity-60 group-hover:opacity-100" aria-label="任务操作">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel className="text-xs text-muted-foreground">{task.name}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => navigate(`/task/${task.uid}`)}>
            <Pencil className="size-4" /> 打开详情
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => runWithUndo('task.update', { uid: task.uid, start: today, baseRevision: task.revision }, '已安排到今天')}>
            <Pin className="size-4" /> 安排到今天
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <CalendarClock className="mr-2 size-4" /> 改期
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              <DropdownMenuItem onSelect={() => runWithUndo('task.update', { uid: task.uid, start: tomorrow(today), baseRevision: task.revision }, '已改到明天')}>
                明天
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => runWithUndo('task.update', { uid: task.uid, start: nextWeek(today), baseRevision: task.revision }, '已改到下周')}>
                下周一
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => runWithUndo('task.update', { uid: task.uid, start: null, baseRevision: task.revision }, '已取消日期')}>
                取消日期
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Circle className="mr-2 size-4" /> 状态
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-40">
              <DropdownMenuItem onSelect={() => run('task.transition', { uid: task.uid, action: 'start', baseRevision: task.revision }, '已开始')}>
                进行中
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run('task.transition', { uid: task.uid, action: 'wait', baseRevision: task.revision }, '已设为等待')}>
                等待
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run('task.transition', { uid: task.uid, action: 'in_review', baseRevision: task.revision }, '已提交待验收')}>
                待验收
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run('task.transition', { uid: task.uid, action: 'cancel', baseRevision: task.revision }, '已取消')}>
                取消
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => run('task.transition', { uid: task.uid, action: 'delete', baseRevision: task.revision }, '已移入回收站')}>
            <Trash2 className="size-4" /> 删除
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function tomorrow(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function nextWeek(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDay();
  const delta = (8 - day) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function TaskList({
  tasks,
  onChanged,
  projects,
  showProject = false,
  empty = '这里还没有待办',
}: {
  tasks: Task[];
  onChanged: () => void;
  projects?: Project[];
  showProject?: boolean;
  empty?: string;
}) {
  if (!tasks.length) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{empty}</div>
    );
  }
  return (
    <div className="divide-y divide-border/60 rounded-xl border bg-card">
      {tasks.map((task) => (
        <div key={task.uid} className="px-1.5">
          <TaskRow
            task={task}
            onChanged={onChanged}
            showProject={showProject}
            projectName={projects?.find((p) => p.uid === task.projectUid)?.name}
          />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center">
      <p className="text-sm font-medium">{title}</p>
      {description ? <p className="max-w-sm text-xs text-muted-foreground">{description}</p> : null}
      {action}
    </div>
  );
}
