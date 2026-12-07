import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock3,
  FolderKanban,
  Plus,
  Sun,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TaskRow } from '@/components/Task/task-row';
import { useApi } from '@/lib/use-api';
import { CalendarItem, Note, Project, Task } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { useGlobalAdd } from '@/components/Shell/global-add';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const NOTE_TONES = [
  'border-[#e3d9f4] bg-[#efe9fa]',
  'border-[#f0e0b4] bg-[#faefce]',
  'border-[#d6e2f8] bg-[#e7eefc]',
  'border-[#cfe4d8] bg-[#e1eee7]',
];

export function TodayPage() {
  const { today, refreshKey, bumpRefresh, user } = useApp();
  const { openAdd } = useGlobalAdd();
  const [monthCursor, setMonthCursor] = React.useState(today);
  const [selectedDate, setSelectedDate] = React.useState(today);

  const tasksRes = useApi<{ items: Task[]; total?: number }>('/tasks', { status: 'open', sort: 'due', limit: 200 }, [refreshKey]);
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);
  const notesRes = useApi<{ items: Note[] }>('/notes', { limit: 3 }, [refreshKey]);

  const gridRes = useApi<{ days: string[]; weekStart: number; date: string }>(
    '/calendar/grid',
    { date: monthCursor, view: 'month' },
    [monthCursor, refreshKey]
  );
  const days = gridRes.data?.days ?? [];
  const rangeFrom = days[0];
  const rangeTo = days.length ? addDay(days[days.length - 1], 1) : today;
  const rangeRes = useApi<{ items: CalendarItem[] }>(
    days.length ? '/calendar' : null,
    { from: rangeFrom, to: rangeTo, showCompleted: true },
    [rangeFrom, rangeTo, refreshKey]
  );

  React.useEffect(() => {
    setMonthCursor(today);
    setSelectedDate(today);
  }, [today]);

  const projects = projectsRes.data?.items ?? [];
  const activeProjects = projects
    .filter((project) => !project.archivedAt && !['done', 'cancelled'].includes(project.status))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, 4);

  const tasks = (tasksRes.data?.items ?? [])
    .filter((task) => task.status !== 'done' && task.status !== 'cancelled' && task.status !== 'archived')
    .sort(compareTask);
  const recentTasks = tasks.slice(0, 10);
  const notes = notesRes.data?.items ?? [];

  const itemsByDay = React.useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of rangeRes.data?.items ?? []) {
      const list = map.get(item.date) ?? [];
      list.push(item);
      map.set(item.date, list);
    }
    return map;
  }, [rangeRes.data]);

  const weekStart = gridRes.data?.weekStart ?? user?.weekStart ?? 1;
  const selectedItems = itemsByDay.get(selectedDate) ?? [];
  const monthDate = new Date(`${monthCursor}T12:00:00`);
  const monthLabel = `${monthDate.getFullYear()} 年 ${monthDate.getMonth() + 1} 月`;

  const shiftMonth = (delta: number) => {
    const next = new Date(`${monthCursor}T12:00:00`);
    next.setDate(1);
    next.setMonth(next.getMonth() + delta);
    const value = toDateInput(next);
    setMonthCursor(value);
    setSelectedDate(value);
  };

  const backToToday = () => {
    setMonthCursor(today);
    setSelectedDate(today);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 py-2">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">我的空间</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-foreground">首页</h1>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <CalendarDays className="size-4" />
            {formatLongDate(today)}
            <span className="text-border">·</span>
            <span className="inline-flex items-center gap-1 text-[#2047bd]">
              <Sun className="size-3.5" /> 今天
            </span>
          </p>
        </div>
        <Button className="bg-[#2047bd] shadow-sm hover:bg-[#183eb3]" onClick={() => openAdd('task')}>
          <Plus className="size-4" /> 新建待办
        </Button>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <div className="min-w-0 space-y-5">
          <section>
            <div className="mb-2.5 flex items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.01em]">进行中的项目</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{activeProjects.length} 个进行中，按最近更新排列</p>
              </div>
              <Link to="/projects" className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-[#2047bd] hover:underline">
                全部项目 <ArrowRight className="size-3.5" />
              </Link>
            </div>

            {projectsRes.loading && !projectsRes.data ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Skeleton className="h-52 w-full" />
                <Skeleton className="h-52 w-full" />
              </div>
            ) : activeProjects.length ? (
              <>
                <div className="scrollbar-none -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0">
                  {activeProjects.map((project) => (
                    <div key={project.uid} className="w-full shrink-0 snap-start sm:w-auto">
                      <ProjectCard project={project} />
                    </div>
                  ))}
                </div>
                {activeProjects.length > 1 ? (
                  <p className="mt-1.5 text-center text-[10px] text-muted-foreground sm:hidden">
                    左右滑动查看 {activeProjects.length} 个项目
                  </p>
                ) : null}
              </>
            ) : (
              <EmptyCard
                icon={<FolderKanban className="size-5" />}
                title="现在没有进行中的项目"
                body="从一个最小项目开始，把内容、待办和资料放在同一个工作台里。"
                action={
                  <Button asChild size="sm" variant="outline">
                    <Link to="/projects">去项目页新建</Link>
                  </Button>
                }
              />
            )}
          </section>

          <section>
            <div className="mb-2.5 flex items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.01em]">最近 10 条待办</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">共 {tasks.length} 条未完成，逾期优先</p>
              </div>
              <Link to="/tasks" className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-[#2047bd] hover:underline">
                查看全部待办 <ArrowRight className="size-3.5" />
              </Link>
            </div>

            <div className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_2px_rgba(23,39,67,.03)]">
              {tasksRes.loading && !tasksRes.data ? (
                <div className="space-y-2 p-3">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : recentTasks.length ? (
                <>
                  <div className="divide-y divide-border/70">
                    {recentTasks.map((task) => (
                      <div key={task.uid} className="px-1">
                        <TaskRow task={task} onChanged={bumpRefresh} showProject dense />
                      </div>
                    ))}
                  </div>
                  {tasks.length > recentTasks.length ? (
                    <div className="border-t bg-muted/25 px-3 py-2">
                      <Link to="/tasks" className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-[#2047bd] hover:underline">
                        还有 {tasks.length - recentTasks.length} 条未完成，查看全部待办 <ArrowRight className="size-3" />
                      </Link>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="p-8 text-center">
                  <p className="text-sm font-medium">待办已经清空</p>
                  <p className="mt-1 text-xs text-muted-foreground">想一条就记一条，先不用管日期。</p>
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => openAdd('task')}>
                    <Plus className="size-4" /> 新增待办
                  </Button>
                </div>
              )}
            </div>
          </section>
        </div>

        <aside className="min-w-0 space-y-4">
          <section className="rounded-2xl border bg-card p-4 shadow-[0_1px_2px_rgba(23,39,67,.03)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">月历</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{monthLabel}</p>
              </div>
              <div className="flex items-center gap-0.5">
                <Button variant="ghost" size="icon" className="size-8" aria-label="上个月" onClick={() => shiftMonth(-1)}>
                  <ChevronLeft className="size-4" />
                </Button>
                <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={backToToday}>
                  今天
                </Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label="下个月" onClick={() => shiftMonth(1)}>
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-7 gap-y-0.5 text-center">
              {Array.from({ length: 7 }, (_, index) => (
                <span key={index} className="pb-1 text-[10px] font-medium text-muted-foreground">
                  {WEEKDAYS[(index + weekStart) % 7]}
                </span>
              ))}
              {(days.length ? days : placeholderDays(monthCursor)).map((day) => {
                const date = new Date(`${day}T12:00:00`);
                const inMonth = date.getMonth() === monthDate.getMonth();
                const isToday = day === today;
                const isSelected = day === selectedDate;
                const items = itemsByDay.get(day) ?? [];
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setSelectedDate(day)}
                    className={cn(
                      'relative mx-auto flex h-9 w-9 flex-col items-center justify-center rounded-lg text-xs transition-colors',
                      inMonth ? 'text-foreground hover:bg-accent' : 'text-muted-foreground/40 hover:bg-muted',
                      isSelected && 'bg-[#2047bd] font-semibold text-white hover:bg-[#2047bd]',
                      isToday && !isSelected && 'ring-1 ring-inset ring-[#2047bd]/50'
                    )}
                    aria-label={`${day}${items.length ? `，${items.length} 项` : ''}`}
                    aria-pressed={isSelected}
                  >
                    <span>{date.getDate()}</span>
                    {items.length ? (
                      <span className="mt-0.5 flex items-center gap-0.5">
                        {items.slice(0, 3).map((item, index) => (
                          <span
                            key={`${item.kind}-${index}`}
                            className={cn(
                              'size-1 rounded-full',
                              isSelected
                                ? 'bg-white/80'
                                : item.kind === 'event' || item.kind === 'feed_event'
                                ? 'bg-[#5f80e7]'
                                : item.isDueMarker
                                ? 'bg-[#b87918]'
                                : 'bg-[#2f7d5b]'
                            )}
                          />
                        ))}
                      </span>
                    ) : (
                      <span className="mt-0.5 h-1" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 border-t pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium">
                  {formatShortDate(selectedDate)} · {WEEKDAYS[new Date(`${selectedDate}T12:00:00`).getDay()]}
                </p>
                <Link to={`/calendar?date=${selectedDate}`} className="text-xs font-medium text-[#2047bd] hover:underline">
                  打开月历
                </Link>
              </div>
              <ul className="mt-2 space-y-1">
                {selectedItems.slice(0, 4).map((item, index) => (
                  <li key={`${item.kind}-${index}`}>
                    <Link
                      to={
                        item.task
                          ? `/task/${item.task.uid}`
                          : `/calendar?date=${item.date}${item.event?.uid ? `&focus=${item.event.uid}` : ''}`
                      }
                      className="flex min-h-8 items-center gap-2 rounded-lg px-1.5 text-xs hover:bg-accent"
                    >
                      <span className="w-10 shrink-0 tabular-nums text-muted-foreground">
                        {item.hasTime ? item.time : '全天'}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.task?.name || item.event?.title || '日程'}</span>
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
                {!selectedItems.length ? (
                  <li className="px-1.5 py-2 text-xs text-muted-foreground">这天还没有安排。</li>
                ) : null}
              </ul>
              <button
                type="button"
                onClick={() => openAdd('event')}
                className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-medium text-[#2047bd] hover:underline"
              >
                <Plus className="size-3.5" /> 新增日程
              </button>
            </div>
          </section>

          <section className="rounded-2xl border bg-card p-4 shadow-[0_1px_2px_rgba(23,39,67,.03)]">
            <div className="flex items-end justify-between gap-2">
              <h2 className="text-base font-semibold">最近笔记</h2>
              <Link to="/notes" className="text-xs font-medium text-[#2047bd] hover:underline">
                查看全部
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {notes.length ? (
                notes.map((note, index) => (
                  <Link
                    key={note.uid}
                    to={`/note/${note.uid}`}
                    className={cn(
                      'block rounded-xl border p-3 transition-colors hover:border-[#2047bd]/50',
                      NOTE_TONES[index % NOTE_TONES.length]
                    )}
                  >
                    <p className="text-[10px] font-medium text-muted-foreground">{noteTypeLabel(note.noteType)}</p>
                    <h3 className="mt-1 line-clamp-1 text-sm font-semibold">{note.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {plainText(note.bodyMarkdown) || '还没有正文'}
                    </p>
                  </Link>
                ))
              ) : (
                <div className="rounded-xl border border-dashed p-4 text-center">
                  <p className="text-xs text-muted-foreground">还没有笔记。</p>
                  <Link to="/notes" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#2047bd]">
                    <Plus className="size-3.5" /> 写第一篇
                  </Link>
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const total = (project.openCount ?? 0) + (project.doneCount ?? 0);
  const done = project.doneCount ?? 0;
  const progress = project.progress ?? (total ? Math.round((done / total) * 100) : 0);
  const notStarted = Math.max((project.openCount ?? 0) - (project.reviewCount ?? 0), 0);
  const nextStep = project.nextStep?.name || project.nextStepText || '还没有下一步';
  const status = project.status === 'waiting' ? '等待中' : project.status === 'planned' ? '已计划' : project.status === 'paused' ? '已暂停' : '进行中';

  return (
    <article className="flex h-full min-w-0 flex-col rounded-2xl border bg-card p-4 shadow-[0_1px_2px_rgba(23,39,67,.03)] transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <CircleDot className="size-4 shrink-0 text-[#2f7d5b]" />
          <Link to={`/project/${project.uid}`} className="truncate text-base font-semibold hover:underline">
            {project.name}
          </Link>
        </div>
        <Badge variant="secondary" className="shrink-0 bg-[#e1eee7] text-[#235f40] hover:bg-[#e1eee7]">
          {status}
        </Badge>
      </div>
      <p className="mt-1.5 line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">
        {project.description || '还没有简介，打开工作台补充项目情况。'}
      </p>

      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            <strong className="font-semibold text-foreground">
              {done}/{total || 0}
            </strong>{' '}
            已完成
          </span>
          <span className="tabular-nums">{progress}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-[#e3e9f4]">
          <div className="h-full rounded-full bg-gradient-to-r from-[#2047bd] to-[#5f80e7]" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-y py-2">
        <ProjectStat label="未完成" value={notStarted} color="text-[#40516d]" />
        <ProjectStat label="待验收" value={project.reviewCount ?? 0} color="text-[#8f4610]" />
        <ProjectStat label="已完成" value={done} color="text-[#235f40]" />
      </div>

      <div className="mt-2 flex min-w-0 items-start gap-2 text-xs">
        <span className="mt-0.5 shrink-0 text-muted-foreground">下一步</span>
        <span className="line-clamp-2 min-w-0 flex-1 font-medium">{nextStep}</span>
        <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 pt-0.5">
        <Button asChild size="sm" variant="secondary" className="bg-[#e8edff] text-[#15399e] hover:bg-[#dce5ff]">
          <Link to={`/project/${project.uid}`}>
            <ArrowRight className="size-3.5" /> 打开工作台
          </Link>
        </Button>
        <Button asChild size="sm" variant="ghost" className="text-muted-foreground">
          <Link to={`/project/${project.uid}?tab=tasks`}>
            <Clock3 className="size-3.5" /> 任务看板
          </Link>
        </Button>
      </div>
    </article>
  );
}

function ProjectStat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="min-w-0 text-center">
      <p className={cn('text-lg font-semibold leading-none tabular-nums', color)}>{value}</p>
      <p className="mt-1 truncate text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}

function EmptyCard({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed bg-card/60 p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e8edff] text-[#15399e]">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{body}</p>
          {action ? <div className="mt-3">{action}</div> : null}
        </div>
      </div>
    </div>
  );
}

function compareTask(a: Task, b: Task) {
  const aOverdue = a.isOverdue ? 0 : 1;
  const bOverdue = b.isOverdue ? 0 : 1;
  if (aOverdue !== bOverdue) return aOverdue - bOverdue;
  const aDate = a.startDate || a.dueDate || '9999-12-31';
  const bDate = b.startDate || b.dueDate || '9999-12-31';
  if (aDate !== bDate) return aDate.localeCompare(bDate);
  const aTime = a.startTime || a.dueTime || '99:99';
  const bTime = b.startTime || b.dueTime || '99:99';
  if (aTime !== bTime) return aTime.localeCompare(bTime);
  return a.name.localeCompare(b.name, 'zh-CN');
}

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDay(date: string, count: number) {
  const next = new Date(`${date}T00:00:00`);
  next.setDate(next.getDate() + count);
  return toDateInput(next);
}

function formatLongDate(date: string) {
  const value = new Date(`${date}T12:00:00`);
  return `${value.getFullYear()} 年 ${value.getMonth() + 1} 月 ${value.getDate()} 日，星期${WEEKDAYS[value.getDay()]}`;
}

function formatShortDate(date: string) {
  const value = new Date(`${date}T12:00:00`);
  return `${value.getMonth() + 1} 月 ${value.getDate()} 日`;
}

function placeholderDays(date: string) {
  const base = new Date(`${date}T12:00:00`);
  base.setDate(1);
  const start = new Date(base);
  start.setDate(1 - ((base.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return toDateInput(day);
  });
}

function noteTypeLabel(type: string) {
  const labels: Record<string, string> = {
    overview: '项目简介',
    spec: '功能规格',
    workflow: '流程',
    review: '复盘',
    output: '产出',
    asset: '资产',
    note: '资料',
  };
  return labels[type] || '资料';
}

function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~\-\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}
