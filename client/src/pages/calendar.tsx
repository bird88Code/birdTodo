import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EventDialog } from '@/components/Calendar/event-dialog';
import { CalendarEvent, CalendarItem, Project } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useApp } from '@/lib/app-context';
import { api } from '@/lib/api';
import { mutate } from '@/lib/offline';

type View = 'month' | 'week' | 'day';

function shift(date: string, view: View, delta: number) {
  const d = new Date(`${date}T00:00:00Z`);
  if (view === 'month') d.setUTCMonth(d.getUTCMonth() + delta);
  else if (view === 'week') d.setUTCDate(d.getUTCDate() + delta * 7);
  else d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function monthLabel(date: string, view: View) {
  const d = new Date(`${date}T00:00:00Z`);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  if (view === 'month') return `${y} 年 ${m} 月`;
  if (view === 'day') return `${y} 年 ${m} 月 ${d.getUTCDate()} 日`;
  return `${y} 年 ${m} 月 · 周`;
}

function weekdayLabels(weekStart: number) {
  const base = ['日', '一', '二', '三', '四', '五', '六'];
  return Array.from({ length: 7 }, (_, i) => base[(i + weekStart) % 7]);
}

export function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { today, refreshKey, bumpRefresh, user, toast } = useApp();
  const [focusDate, setFocusDate] = React.useState<string | null>(params.get('date'));
  const [dialog, setDialog] = React.useState<{ open: boolean; event?: CalendarEvent | null; defaults?: { date?: string; time?: string } }>({ open: false });
  const [showExternal, setShowExternal] = React.useState(true);

  const view = (params.get('view') as View) || 'month';
  const date = params.get('date') || today;
  const projectUid = params.get('projectUid') || '';

  const gridRes = useApi<{ days: string[]; weekStart: number; date: string }>('/calendar/grid', { date, view }, [date, view, refreshKey]);
  const days = gridRes.data?.days ?? [today];
  const rangeFrom = days[0];
  const rangeTo = addDay(days[days.length - 1], 1);

  const rangeRes = useApi<{ items: CalendarItem[]; counts: any }>(
    '/calendar',
    { from: rangeFrom, to: rangeTo, projectUid: projectUid || undefined, includeExternal: showExternal, showCompleted: true },
    [rangeFrom, rangeTo, projectUid, showExternal, refreshKey]
  );
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);
  const feedsRes = useApi<{ items: any[] }>('/calendar/feeds', undefined, [refreshKey]);

  const itemsByDay = React.useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of rangeRes.data?.items ?? []) {
      const list = map.get(item.date) ?? [];
      list.push(item);
      map.set(item.date, list);
    }
    return map;
  }, [rangeRes.data]);

  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  const quickAdd = (day: string, kind: 'task' | 'event', time?: string) => {
    if (kind === 'event') {
      setDialog({ open: true, event: null, defaults: { date: day, time } });
    } else {
      setFocusDate(day);
      void createTaskOn(day);
    }
  };

  const createTaskOn = async (day: string) => {
    if (!user) return;
    const name = window.prompt(`在 ${day} 加一条待办`, '');
    if (!name?.trim()) return;
    try {
      await mutate(user.id, {
        type: 'task.create',
        entityType: 'task',
        entityUid: 'pending',
        payload: { name: name.trim(), start: day, projectUid: projectUid || null },
      });
      toast({ title: '已加入日历', description: `${day} · ${name}`, tone: 'success' });
      bumpRefresh();
    } catch (err: any) {
      toast({ title: '创建失败', description: err?.message, tone: 'error' });
    }
  };

  const rescheduleTask = async (taskUid: string, revision: number, day: string) => {
    if (!user) return;
    try {
      await mutate(user.id, {
        type: 'task.update',
        entityType: 'task',
        entityUid: taskUid,
        baseRevision: revision,
        payload: { uid: taskUid, start: day },
      });
      toast({ title: '已改期', description: day, tone: 'success' });
      bumpRefresh();
    } catch (err: any) {
      toast({ title: '改期失败', description: err?.message, tone: 'error' });
    }
  };

  const onDrop = (day: string, event: React.DragEvent) => {
    event.preventDefault();
    const raw = event.dataTransfer.getData('application/birdtodo-task');
    if (!raw) return;
    try {
      const { uid, revision } = JSON.parse(raw);
      void rescheduleTask(uid, revision, day);
    } catch {
      /* ignore */
    }
  };

  const openItem = (item: CalendarItem) => {
    if (item.kind === 'event' && item.event) {
      api
        .get<CalendarEvent>(`/calendar/events/${item.event.uid}`)
        .then((event) => setDialog({ open: true, event: { ...event, startDate: item.date } }))
        .catch(() => toast({ title: '日程已不可用', tone: 'error' }));
    } else if (item.kind === 'task' || item.kind === 'task_due') {
      // 走路由跳转而不是改 location：安装版用的是 hash 路由，整页跳转会丢掉路由上下文
      navigate(`/task/${item.task!.uid}`);
    }
  };

  const weeks = React.useMemo(() => {
    if (view !== 'month') return [];
    const rows: string[][] = [];
    for (let i = 0; i < days.length; i += 7) rows.push(days.slice(i, i + 7));
    return rows;
  }, [days, view]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 py-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <CalendarDays className="size-5" /> {monthLabel(date, view)}
          </h1>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="size-8" aria-label="上一段" onClick={() => setParam({ date: shift(date, view, -1) })}>
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="outline" size="sm" className="h-8" onClick={() => setParam({ date: today })}>
              今天
            </Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label="下一段" onClick={() => setParam({ date: shift(date, view, 1) })}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="日历视图">
            {(['month', 'week', 'day'] as View[]).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setParam({ view: v })}
                className={`rounded-md px-2.5 py-1 text-xs ${view === v ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
              >
                {v === 'month' ? '月' : v === 'week' ? '周' : '日'}
              </button>
            ))}
          </div>
          <Select value={projectUid || 'none'} onValueChange={(v) => setParam({ projectUid: v === 'none' ? null : v })}>
            <SelectTrigger className="h-8 w-[10rem] text-xs">
              <SelectValue placeholder="全部项目" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">全部项目</SelectItem>
              {(projectsRes.data?.items ?? []).map((p) => (
                <SelectItem key={p.uid} value={p.uid}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" className="h-8" onClick={() => setShowExternal((v) => !v)}>
            {showExternal ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            外部日历
          </Button>
          <Button size="sm" className="h-8" onClick={() => setDialog({ open: true, event: null, defaults: { date } })}>
            <Plus className="size-4" /> 新建
          </Button>
        </div>
      </header>

      {rangeRes.error && !rangeRes.data ? (
        <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {rangeRes.error.code === 'offline' ? '当前离线，日历显示缓存数据。' : rangeRes.error.message}
        </div>
      ) : rangeRes.loading && !rangeRes.data ? (
        <Skeleton className="h-[28rem] w-full" />
      ) : view === 'month' ? (
        <>
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs text-muted-foreground">
            {weekdayLabels(gridRes.data?.weekStart ?? 1).map((label) => (
              <div key={label} className="py-1.5">
                周{label}
              </div>
            ))}
          </div>
          {weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7 border-b last:border-b-0">
              {week.map((day) => {
                const items = itemsByDay.get(day) ?? [];
                const isToday = day === today;
                const inMonth = day.slice(0, 7) === date.slice(0, 7);
                return (
                  <div
                    key={day}
                    className={`min-h-[3.75rem] border-r p-0.5 last:border-r-0 md:min-h-[6.5rem] md:p-1 ${inMonth ? '' : 'bg-muted/20'}`}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => onDrop(day, e)}
                  >
                    <div className="mb-1 flex items-center justify-between px-0.5">
                      <button
                        type="button"
                        onClick={() => setParam({ date: day, view: 'month' })}
                        className={`flex size-5 items-center justify-center rounded-full text-[11px] md:size-6 md:text-xs ${isToday ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'}`}
                      >
                        {Number(day.slice(8))}
                      </button>
                      <button
                        type="button"
                        className="hidden rounded p-0.5 text-muted-foreground hover:bg-accent md:block md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
                        onClick={() => quickAdd(day, 'task')}
                        aria-label={`在 ${day} 新增待办`}
                      >
                        <Plus className="size-3" />
                      </button>
                    </div>
                    <div className="hidden space-y-0.5 md:block">
                      {items.slice(0, 3).map((item, idx) => (
                        <CalendarChip key={`${item.kind}-${item.task?.uid ?? item.event?.uid}-${idx}`} item={item} onOpen={openItem} onDrop={onDrop} />
                      ))}
                      {items.length > 3 ? (
                        <button className="px-1 text-[10px] text-muted-foreground hover:underline" onClick={() => setParam({ date: day, view: 'day' })}>
                          +{items.length - 3} 更多
                        </button>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap justify-center gap-0.5 px-0.5 pt-0.5 md:hidden">
                      {items.slice(0, 4).map((item, idx) => (
                        <span
                          key={`${item.kind}-${idx}`}
                          className={`size-1.5 rounded-full ${
                            item.kind === 'event'
                              ? 'bg-emerald-500'
                              : item.kind === 'feed_event'
                              ? 'bg-slate-400'
                              : item.isDueMarker
                              ? 'bg-destructive'
                              : 'bg-primary'
                          }`}
                        />
                      ))}
                      {items.length > 4 ? <span className="text-[8px] leading-none text-muted-foreground">+{items.length - 4}</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {/* 手机上月视图格子太窄，补一份所选日期的完整清单，保证标题可读可点 */}
        <div className="mt-3 md:hidden">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-medium">{date} 当天</h3>
            <Button size="sm" variant="outline" onClick={() => setParam({ view: 'day' })}>
              看当天
            </Button>
          </div>
          {(itemsByDay.get(date) ?? []).length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-xs text-muted-foreground">这天没有安排。</p>
          ) : (
            <div className="space-y-1.5">
              {(itemsByDay.get(date) ?? []).map((item, idx) => {
                const title = item.task?.name ?? item.event?.title ?? '';
                const dot = item.kind === 'event'
                  ? 'bg-emerald-500'
                  : item.kind === 'feed_event'
                  ? 'bg-slate-400'
                  : item.isDueMarker
                  ? 'bg-destructive'
                  : 'bg-primary';
                return (
                  <button
                    key={`${item.kind}-${idx}`}
                    type="button"
                    onClick={() => openItem(item)}
                    className="flex w-full items-center gap-2 rounded-lg border bg-card px-2.5 py-2 text-left"
                  >
                    <span className={`size-1.5 shrink-0 rounded-full ${dot}`} />
                    <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {item.kind === 'task_due' ? '截止' : item.hasTime ? item.time : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        </>
      ) : view === 'week' ? (
        <div className="grid grid-cols-7 gap-1 rounded-xl border bg-card p-1.5">
          {days.map((day) => {
            const items = itemsByDay.get(day) ?? [];
            return (
              <div
                key={day}
                className={`min-h-[20rem] rounded-lg p-1 ${day === today ? 'bg-primary/5 ring-1 ring-primary/30' : ''}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onDrop(day, e)}
              >
                <div className="mb-1 flex items-center justify-between">
                  <button className="text-xs font-medium" onClick={() => setParam({ date: day, view: 'day' })}>
                    {day.slice(5)} 周{weekdayLabels(1)[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]}
                  </button>
                  <button onClick={() => quickAdd(day, 'event')} aria-label={`在 ${day} 新增日程`} className="text-muted-foreground">
                    <Plus className="size-3" />
                  </button>
                </div>
                <div className="space-y-0.5">
                  {items.map((item, idx) => (
                    <CalendarChip key={`${item.kind}-${item.task?.uid ?? item.event?.uid}-${idx}`} item={item} onOpen={openItem} onDrop={onDrop} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border bg-card">
          <div className="border-b p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-medium">{days[0]}</h2>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" className="h-7" onClick={() => quickAdd(days[0], 'task')}>
                  加待办
                </Button>
                <Button size="sm" variant="outline" className="h-7" onClick={() => quickAdd(days[0], 'event')}>
                  加日程
                </Button>
              </div>
            </div>
            <DayAgenda items={itemsByDay.get(days[0]) ?? []} onOpen={openItem} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-primary" /> 待办排期
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2 rounded-full border border-destructive" /> 截止
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-emerald-500" /> 独立日程
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-slate-400" /> 外部订阅（只读）
        </span>
        <span>· 桌面可拖动待办改期，手机用任务行菜单改期</span>
        {(feedsRes.data?.items ?? []).length ? (
          <span>
            · 订阅 {feedsRes.data!.items.length} 个
            {(feedsRes.data!.items as any[]).filter((f) => f.lastStatus === 'error').length ? (
              <Badge variant="destructive" className="ml-1 h-4 px-1 text-[10px]">
                部分订阅失败
              </Badge>
            ) : null}
          </span>
        ) : null}
        {focusDate ? <span className="hidden">{focusDate}</span> : null}
      </div>

      <EventDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((prev) => ({ ...prev, open }))}
        event={dialog.event ?? null}
        defaults={dialog.defaults}
        projects={projectsRes.data?.items ?? []}
        onSaved={() => {
          rangeRes.reload();
          bumpRefresh();
        }}
      />
    </div>
  );
}

function DayAgenda({ items, onOpen }: { items: CalendarItem[]; onOpen: (item: CalendarItem) => void }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">这一天还没有安排。</p>;
  const allDay = items.filter((i) => !i.hasTime);
  const timed = items.filter((i) => i.hasTime);
  return (
    <div className="space-y-3">
      {allDay.length ? (
        <div>
          <div className="mb-1 text-xs text-muted-foreground">全天</div>
          <div className="space-y-1">
            {allDay.map((item, idx) => (
              <CalendarChip key={`allday-${item.task?.uid ?? item.event?.uid}-${idx}`} item={item} onOpen={onOpen} onDrop={() => {}} full />
            ))}
          </div>
        </div>
      ) : null}
      <div className="space-y-1">
        {timed.map((item, idx) => (
          <CalendarChip key={`timed-${item.task?.uid ?? item.event?.uid}-${idx}`} item={item} onOpen={onOpen} onDrop={() => {}} full />
        ))}
      </div>
    </div>
  );
}

function CalendarChip({
  item,
  onOpen,
  onDrop,
  full = false,
}: {
  item: CalendarItem;
  onOpen: (item: CalendarItem) => void;
  onDrop: (day: string, event: React.DragEvent) => void;
  full?: boolean;
}) {
  const task = item.task;
  const event = item.event;
  const title = task?.name ?? event?.title ?? '';
  const isDue = item.isDueMarker;
  const isExternal = item.kind === 'feed_event';
  const isProjection = item.kind === 'task_projection';
  const isEvent = item.kind === 'event';

  const tone = isExternal
    ? 'border-slate-300 bg-slate-50 text-slate-600'
    : isEvent
    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
    : isDue
    ? 'border-destructive/40 bg-destructive/5 text-destructive'
    : isProjection
    ? 'border-dashed border-primary/30 bg-primary/[0.03] text-muted-foreground'
    : 'border-primary/30 bg-primary/5 text-primary';

  const draggable = Boolean(task && !isDue && !isProjection && item.editable);

  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        if (!task) return;
        e.dataTransfer.setData('application/birdtodo-task', JSON.stringify({ uid: task.uid, revision: task.revision }));
      }}
      onDragOver={(e) => {
        if (draggable) e.preventDefault();
      }}
      onDrop={(e) => onDrop(item.date, e)}
      className={`cursor-pointer rounded border px-1.5 py-1 text-[11px] leading-tight ${tone} ${full ? 'text-sm' : 'truncate'}`}
      title={title}
      onClick={() => onOpen(item)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(item);
        }
      }}
    >
      {item.hasTime && item.time ? <span className="mr-1 opacity-70">{item.time}</span> : null}
      {isDue ? <span className="mr-1">截止</span> : null}
      {isProjection ? <span className="mr-1 opacity-70">计划</span> : null}
      <span className={isProjection ? 'italic' : ''}>{title}</span>
      {isExternal ? <span className="ml-1 opacity-60">· 外部</span> : null}
    </div>
  );
}

function addDay(date: string, delta: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export { Link };
