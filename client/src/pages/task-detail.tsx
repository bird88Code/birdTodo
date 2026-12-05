import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  ExternalLink,
  EyeOff,
  Flag,
  ListChecks,
  Loader2,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useApi } from '@/lib/use-api';
import { Task, Project } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { isoToDateInput } from '@/lib/time';
import { mutate, newClientUid } from '@/lib/offline';

const REMINDER_OPTIONS = [
  { value: 'none', label: '不提醒' },
  { value: 'on_time', label: '准时' },
  { value: '10m', label: '提前 10 分钟' },
  { value: '1h', label: '提前 1 小时' },
  { value: '1d', label: '提前 1 天' },
  { value: 'at', label: '指定时刻' },
];

const RECURRENCE_OPTIONS = [
  { value: 'none', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekdays', label: '工作日' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
  { value: 'yearly', label: '每年' },
];

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** ISO 时间转 datetime-local 输入值（浏览器本地时区） */
function toLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function combine(date: string, time: string) {
  if (!date) return null;
  return time ? `${date}T${time}` : date;
}

export function TaskDetailPage() {
  const { uid } = useParams<{ uid: string }>();
  const navigate = useNavigate();
  const { user, toast, bumpRefresh, refreshKey } = useApp();
  const taskRes = useApi<Task & { subtasks?: Task[]; checklist?: Task[]; recurrencePreview?: string[] }>(
    uid ? `/tasks/${uid}` : null,
    undefined,
    [uid, refreshKey]
  );
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);

  const task = taskRes.data;
  const [name, setName] = React.useState('');
  const [note, setNote] = React.useState('');
  const [projectUid, setProjectUid] = React.useState('none');
  const [startDate, setStartDate] = React.useState('');
  const [startTime, setStartTime] = React.useState('');
  const [dueDate, setDueDate] = React.useState('');
  const [dueTime, setDueTime] = React.useState('');
  const [reminderOffset, setReminderOffset] = React.useState('none');
  const [reminderAt, setReminderAt] = React.useState('');
  const [deferUntil, setDeferUntil] = React.useState('');
  const [recurrenceType, setRecurrenceType] = React.useState('none');
  const [recurrenceWeekdays, setRecurrenceWeekdays] = React.useState<number[]>([]);
  const [recurrenceInterval, setRecurrenceInterval] = React.useState('1');
  const [recurrenceMonthDay, setRecurrenceMonthDay] = React.useState('');
  const [recurrenceMonthEnd, setRecurrenceMonthEnd] = React.useState(false);
  const [recurrenceWeekOfMonth, setRecurrenceWeekOfMonth] = React.useState('');
  const [recurrenceWeekday, setRecurrenceWeekday] = React.useState('');
  const [recurrenceEndDate, setRecurrenceEndDate] = React.useState('');
  const [recurrenceEndCount, setRecurrenceEndCount] = React.useState('');
  const [completionBased, setCompletionBased] = React.useState(false);
  const [seriesScope, setSeriesScope] = React.useState<'single' | 'future'>('future');
  const [priority, setPriority] = React.useState('medium');
  const [tags, setTags] = React.useState('');
  const [hydrated, setHydrated] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [newSubtask, setNewSubtask] = React.useState('');
  const [newCheck, setNewCheck] = React.useState('');

  React.useEffect(() => {
    if (!task || hydrated === task.uid + ':' + task.revision) return;
    setName(task.name);
    setNote(task.note || '');
    setProjectUid(task.projectUid || 'none');
    setStartDate(task.startDate || '');
    setStartTime(task.startTime || '');
    setDueDate(task.dueDate || '');
    setDueTime(task.dueTime || '');
    setReminderOffset(task.reminderOffset || 'none');
    setReminderAt(task.reminderOffset === 'at' ? toLocalInput(task.reminderAt) : '');
    setDeferUntil(isoToDateInput(task.deferUntil, user?.timezone || 'Asia/Shanghai'));
    setRecurrenceType(task.recurrence?.type || 'none');
    setRecurrenceWeekdays(task.recurrence?.weekdays || []);
    setRecurrenceInterval(String(task.recurrence?.interval ?? 1));
    setRecurrenceMonthDay(task.recurrence?.monthDay && task.recurrence.monthDay > 0 ? String(task.recurrence.monthDay) : '');
    setRecurrenceMonthEnd(task.recurrence?.monthDay === -1);
    setRecurrenceWeekOfMonth(task.recurrence?.weekOfMonth != null ? String(task.recurrence.weekOfMonth) : '');
    setRecurrenceWeekday(task.recurrence?.weekday != null ? String(task.recurrence.weekday) : '');
    setRecurrenceEndDate(task.recurrence?.endDate || '');
    setRecurrenceEndCount(task.recurrence?.endCount != null ? String(task.recurrence.endCount) : '');
    setCompletionBased(Boolean(task.recurrence?.completionBased));
    setPriority(task.priority || 'medium');
    setTags((task.tags || []).join(', '));
    setHydrated(task.uid + ':' + task.revision);
  }, [task, hydrated]);

  const save = async () => {
    if (!task || !user) return;
    setBusy(true);
    try {
      // 改了排期/截止且任务是重复系列时，必须明确「仅这次」还是「这次及以后」
      const dateChanged =
        combine(startDate, startTime) !== combine(task.startDate, task.startTime) ||
        combine(dueDate, dueTime) !== combine(task.dueDate, task.dueTime);
      const seriesApply = dateChanged && (task.recurrence?.type || 'none') !== 'none';

      const res = await mutate(user.id, {
        type: 'task.update',
        entityType: 'task',
        entityUid: task.uid,
        baseRevision: task.revision,
        payload: {
          uid: task.uid,
          baseRevision: task.revision,
          name: name.trim() || task.name,
          note,
          projectUid: projectUid === 'none' ? null : projectUid,
          start: combine(startDate, startTime),
          due: combine(dueDate, dueTime),
          deferUntil: deferUntil || null,
          reminderOffset: reminderOffset === 'none' ? null : reminderOffset,
          reminderAt: reminderOffset === 'at' && reminderAt ? reminderAt : null,
          priority,
          tags: tags
            .split(',')
            .map((t) => t.trim().replace(/^#/, ''))
            .filter(Boolean),
          recurrence:
            recurrenceType === 'none'
              ? { type: 'none' }
              : {
                  type: recurrenceType,
                  interval: Math.max(1, Number(recurrenceInterval) || 1),
                  weekdays: recurrenceType === 'weekly' && recurrenceWeekdays.length ? recurrenceWeekdays : undefined,
                  monthDay:
                    recurrenceType === 'monthly'
                      ? recurrenceMonthEnd
                        ? -1
                        : recurrenceMonthDay
                        ? Number(recurrenceMonthDay)
                        : undefined
                      : undefined,
                  weekOfMonth:
                    recurrenceType === 'monthly' && recurrenceWeekOfMonth ? Number(recurrenceWeekOfMonth) : undefined,
                  weekday:
                    recurrenceType === 'monthly' && recurrenceWeekOfMonth && recurrenceWeekday !== ''
                      ? Number(recurrenceWeekday)
                      : undefined,
                  endDate: recurrenceEndDate || undefined,
                  endCount: recurrenceEndCount && Number(recurrenceEndCount) > 0 ? Number(recurrenceEndCount) : undefined,
                  completionBased,
                },
          ...(seriesApply ? { applySeries: seriesScope } : {}),
        },
        optimistic: { kind: 'task', snapshot: { ...task, name: name.trim() } },
      });
      toast({ title: res.queued ? '已保存（待同步）' : '已保存', tone: 'success' });
      bumpRefresh();
      await taskRes.reload();
    } catch (err: any) {
      toast({ title: '保存失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const transition = async (action: string, label: string) => {
    if (!task || !user) return;
    setBusy(true);
    try {
      const res = await mutate(user.id, {
        type: 'task.transition',
        entityType: 'task',
        entityUid: task.uid,
        baseRevision: task.revision,
        payload: { uid: task.uid, action, baseRevision: task.revision, cascadeSubtasks: true },
      });
      toast({ title: res.queued ? `${label}（待同步）` : label, tone: 'success' });
      bumpRefresh();
      await taskRes.reload();
    } catch (err: any) {
      toast({ title: '操作失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const addChild = async (isChecklistItem: boolean) => {
    const text = (isChecklistItem ? newCheck : newSubtask).trim();
    if (!text || !task || !user) return;
    const childUid = newClientUid('t');
    try {
      await mutate(user.id, {
        type: 'task.create',
        entityType: 'task',
        entityUid: childUid,
        payload: {
          uid: childUid,
          name: text,
          parentUid: task.uid,
          projectUid: task.projectUid,
          isChecklistItem,
        },
      });
      if (isChecklistItem) setNewCheck('');
      else setNewSubtask('');
      bumpRefresh();
      await taskRes.reload();
    } catch (err: any) {
      toast({ title: '添加失败', description: err?.message, tone: 'error' });
    }
  };

  const toggleChild = async (child: Task) => {
    if (!user) return;
    try {
      await mutate(user.id, {
        type: 'task.transition',
        entityType: 'task',
        entityUid: child.uid,
        baseRevision: child.revision,
        payload: {
          uid: child.uid,
          action: child.status === 'done' ? 'reopen' : 'complete',
          baseRevision: child.revision,
        },
      });
      bumpRefresh();
      await taskRes.reload();
    } catch (err: any) {
      toast({ title: '更新失败', description: err?.message, tone: 'error' });
    }
  };

  if (taskRes.loading && !task) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-3 py-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (taskRes.error && !task) {
    return (
      <div className="mx-auto w-full max-w-2xl py-10 text-center">
        <p className="text-sm text-muted-foreground">{taskRes.error.message}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate('/tasks')}>
          回到全部待办
        </Button>
      </div>
    );
  }

  if (!task) return null;

  const done = task.status === 'done';
  const project = projectsRes.data?.items.find((p) => p.uid === task.projectUid);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft className="size-4" /> 返回
        </Button>
        {project ? (
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/project/${project.uid}`}>
              {project.name} <ExternalLink className="size-3.5" />
            </Link>
          </Button>
        ) : (
          <Badge variant="secondary">日常待办</Badge>
        )}
        {task.status === 'in_review' ? <Badge variant="outline">待验收</Badge> : null}
        {task.isOverdue ? <Badge variant="destructive">已逾期</Badge> : null}
        <span className="ml-auto text-xs text-muted-foreground">版本 {task.revision}</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-4">
          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-start gap-3">
              <Checkbox
                checked={done}
                onCheckedChange={() => transition(done ? 'reopen' : 'complete', done ? '已重新打开' : '已完成')}
                className="mt-1.5"
              />
              <div className="min-w-0 flex-1 space-y-3">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="border-none px-0 text-lg font-semibold shadow-none focus-visible:ring-0"
                  placeholder="待办标题"
                />
                <Textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={5}
                  placeholder="补充说明、链接、验收标准…"
                  className="resize-y"
                />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
              <Button size="sm" onClick={save} disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                保存修改
              </Button>
              <Button size="sm" variant="outline" onClick={() => transition('start', '已开始')}>
                开始做
              </Button>
              <Button size="sm" variant="outline" onClick={() => transition('in_review', '已提交待验收')}>
                <CheckCircle2 className="size-4" /> 提交待验收
              </Button>
              <Button size="sm" variant="outline" onClick={() => transition('wait', '已设为等待')}>
                等待
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                onClick={() => {
                  transition('delete', '已移入回收站');
                  navigate('/tasks');
                }}
              >
                <Trash2 className="size-4" /> 删除
              </Button>
            </div>
          </div>

          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
              <ListChecks className="size-4 text-muted-foreground" /> 子任务与检查项
            </h2>
            <div className="space-y-1">
              {(task.checklist ?? []).map((item) => (
                <label key={item.uid} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent/40">
                  <Checkbox checked={item.status === 'done'} onCheckedChange={() => toggleChild(item)} />
                  <span className={item.status === 'done' ? 'text-muted-foreground line-through' : ''}>{item.name}</span>
                </label>
              ))}
              {(task.subtasks ?? []).map((item) => (
                <div key={item.uid} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent/40">
                  <Checkbox checked={item.status === 'done'} onCheckedChange={() => toggleChild(item)} />
                  <Link to={`/task/${item.uid}`} className="min-w-0 flex-1 truncate hover:underline">
                    {item.name}
                  </Link>
                  <span className="text-[11px] text-muted-foreground">{item.statusLabel}</span>
                </div>
              ))}
              {!(task.subtasks ?? []).length && !(task.checklist ?? []).length ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">还没有子任务。</p>
              ) : null}
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="flex gap-2">
                <Input
                  value={newSubtask}
                  onChange={(e) => setNewSubtask(e.target.value)}
                  placeholder="加一个子任务"
                  onKeyDown={(e) => e.key === 'Enter' && addChild(false)}
                />
                <Button size="sm" variant="outline" onClick={() => addChild(false)}>
                  <Plus className="size-4" />
                </Button>
              </div>
              <div className="flex gap-2">
                <Input
                  value={newCheck}
                  onChange={(e) => setNewCheck(e.target.value)}
                  placeholder="加一个检查项"
                  onKeyDown={(e) => e.key === 'Enter' && addChild(true)}
                />
                <Button size="sm" variant="outline" onClick={() => addChild(true)}>
                  <Plus className="size-4" />
                </Button>
              </div>
            </div>
          </section>

          {task.recurrence?.type && task.recurrence.type !== 'none' ? (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Repeat className="size-4 text-muted-foreground" /> 重复实例
              </h2>
              <p className="mb-2 text-xs text-muted-foreground">
                下一次：
                {(task.recurrencePreview ?? []).join('、') || '—'}
              </p>
              <ul className="space-y-1 text-xs">
                {(task.occurrences ?? []).map((o) => (
                  <li key={o.occurrenceKey} className="flex items-center justify-between rounded bg-muted/50 px-2 py-1">
                    <span>
                      {o.occurrenceKey}
                      {o.exception?.action === 'modified' ? (
                        <span className="ml-1 text-amber-600">已改期 → {o.exception.to}</span>
                      ) : null}
                    </span>
                    <span className={o.completedAt ? 'text-emerald-600' : 'text-muted-foreground'}>
                      {o.completedAt ? '已完成' : o.exception ? '已挪走' : '未完成'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className="space-y-4">
          <div className="space-y-3 rounded-xl border bg-card p-4">
            <div className="space-y-1.5">
              <Label>项目</Label>
              <Select value={projectUid} onValueChange={setProjectUid}>
                <SelectTrigger>
                  <SelectValue placeholder="日常待办" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">日常待办</SelectItem>
                  {(projectsRes.data?.items ?? []).map((p) => (
                    <SelectItem key={p.uid} value={p.uid}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <CalendarClock className="size-3.5" /> 排期
              </Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} disabled={!startDate} />
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Clock3 className="size-3.5" /> 截止
              </Label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              <Input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} disabled={!dueDate} />
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <EyeOff className="size-3.5" /> 延后显示
              </Label>
              <Input type="date" value={deferUntil} onChange={(e) => setDeferUntil(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">
                到这一天之前，任务先从「今天」和「全部待办」里藏起来；搜索和本页仍可访问。
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>提醒</Label>
              <Select value={reminderOffset} onValueChange={setReminderOffset}>
                <SelectTrigger>
                  <SelectValue placeholder="不提醒" />
                </SelectTrigger>
                <SelectContent>
                  {REMINDER_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {reminderOffset === 'at' ? (
                <Input type="datetime-local" value={reminderAt} onChange={(e) => setReminderAt(e.target.value)} />
              ) : null}
              {task.reminderAt ? (
                <p className="text-[11px] text-muted-foreground">将在 {new Date(task.reminderAt).toLocaleString()} 提醒</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Repeat className="size-3.5" /> 重复
              </Label>
              <Select value={recurrenceType} onValueChange={setRecurrenceType}>
                <SelectTrigger>
                  <SelectValue placeholder="不重复" />
                </SelectTrigger>
                <SelectContent>
                  {RECURRENCE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {recurrenceType !== 'none' && recurrenceType !== 'weekdays' ? (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-muted-foreground">每</span>
                  <Input
                    type="number"
                    min={1}
                    max={99}
                    className="h-8 w-16"
                    value={recurrenceInterval}
                    onChange={(e) => setRecurrenceInterval(e.target.value)}
                  />
                  <span className="text-[11px] text-muted-foreground">
                    {recurrenceType === 'daily'
                      ? '天一次'
                      : recurrenceType === 'weekly'
                      ? '周一次'
                      : recurrenceType === 'monthly'
                      ? '月一次'
                      : '年一次'}
                  </span>
                </div>
              ) : null}

              {recurrenceType === 'weekly' ? (
                <div className="flex flex-wrap gap-1 pt-1">
                  {WEEKDAY_LABELS.map((label, index) => {
                    const active = recurrenceWeekdays.includes(index);
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() =>
                          setRecurrenceWeekdays((prev) =>
                            prev.includes(index) ? prev.filter((d) => d !== index) : [...prev, index].sort()
                          )
                        }
                        className={`rounded-md border px-2 py-1 text-[11px] ${
                          active ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-muted-foreground'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {recurrenceType === 'monthly' ? (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox checked={recurrenceMonthEnd} onCheckedChange={(v) => setRecurrenceMonthEnd(Boolean(v))} />
                    每月最后一天
                  </label>
                  {!recurrenceMonthEnd ? (
                    <Input
                      type="number"
                      min={1}
                      max={31}
                      placeholder="几号（留空跟随当前排期）"
                      value={recurrenceMonthDay}
                      onChange={(e) => setRecurrenceMonthDay(e.target.value)}
                    />
                  ) : null}
                  <div className="flex gap-2">
                    <Select value={recurrenceWeekOfMonth || 'none'} onValueChange={(v) => setRecurrenceWeekOfMonth(v === 'none' ? '' : v)}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="第几个星期" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">不按星期</SelectItem>
                        <SelectItem value="1">第一个星期</SelectItem>
                        <SelectItem value="2">第二个星期</SelectItem>
                        <SelectItem value="3">第三个星期</SelectItem>
                        <SelectItem value="4">第四个星期</SelectItem>
                        <SelectItem value="-1">最后一个星期</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={recurrenceWeekday === '' ? 'none' : recurrenceWeekday}
                      onValueChange={(v) => setRecurrenceWeekday(v === 'none' ? '' : v)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="星期几" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">—</SelectItem>
                        {WEEKDAY_LABELS.map((label, index) => (
                          <SelectItem key={label} value={String(index)}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ) : null}

              <div className="flex items-center gap-2 pt-1">
                <span className="whitespace-nowrap text-[11px] text-muted-foreground">结束日期</span>
                <Input type="date" value={recurrenceEndDate} onChange={(e) => setRecurrenceEndDate(e.target.value)} />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <span className="whitespace-nowrap text-[11px] text-muted-foreground">结束次数</span>
                <Input
                  type="number"
                  min={1}
                  className="w-24"
                  placeholder="不限"
                  value={recurrenceEndCount}
                  onChange={(e) => setRecurrenceEndCount(e.target.value)}
                />
                <span className="text-[11px] text-muted-foreground">累计完成这么多次后结束</span>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                <Checkbox checked={completionBased} onCheckedChange={(v) => setCompletionBased(Boolean(v))} />
                完成后再算下一次
              </label>
            </div>

            {task.recurrence?.type && task.recurrence.type !== 'none' ? (
              <div className="space-y-1.5">
                <Label>改期范围</Label>
                <Select value={seriesScope} onValueChange={(v) => setSeriesScope(v as 'single' | 'future')}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">仅这次</SelectItem>
                    <SelectItem value="future">这次及以后</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">改动排期或截止时按这个范围生效。</p>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Flag className="size-3.5" /> 优先级
              </Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="high">高</SelectItem>
                  <SelectItem value="medium">中</SelectItem>
                  <SelectItem value="low">低</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>标签</Label>
              <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="选品, 剪辑" />
            </div>

            <Separator />
            <Button className="w-full" onClick={save} disabled={busy}>
              保存
            </Button>
          </div>

          <div className="rounded-xl border bg-card p-4 text-xs text-muted-foreground">
            <p>创建：{task.createdAt ? new Date(task.createdAt).toLocaleString() : '—'}</p>
            <p>更新：{task.updatedAt ? new Date(task.updatedAt).toLocaleString() : '—'}</p>
            {task.completedAt ? <p>完成：{new Date(task.completedAt).toLocaleString()}</p> : null}
            {task.deliveryAt ? <p>交付记录：{new Date(task.deliveryAt).toLocaleString()}</p> : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
