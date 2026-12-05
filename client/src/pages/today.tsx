import * as React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronRight, Plus, Sun } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { TaskRow } from '@/components/Task/task-row';
import { useApi } from '@/lib/use-api';
import { TodayPayload, Project } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { useGlobalAdd } from '@/components/Shell/global-add';

export function TodayPage() {
  const { today, refreshKey, bumpRefresh } = useApp();
  const { openAdd } = useGlobalAdd();
  const [scope, setScope] = React.useState<'all' | 'personal' | 'project'>('all');
  const todayRes = useApi<TodayPayload>('/today', { date: today }, [today, refreshKey]);
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);

  const projectMap = new Map((projectsRes.data?.items ?? []).map((p) => [p.uid, p.name]));
  const filter = (tasks: any[]) =>
    tasks.filter((t) => (scope === 'all' ? true : scope === 'personal' ? !t.projectUid : Boolean(t.projectUid)));

  const data = todayRes.data;
  const overdue = filter(data?.overdue ?? []);
  const planned = filter(data?.plannedToday ?? []);
  const completed = filter(data?.completedToday ?? []);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 py-2">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Sun className="size-5 text-amber-500" />
            今天
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {today}
            {data ? ` · ${data.counts.today} 项要做 · ${data.counts.overdue} 项逾期 · ${data.counts.events} 个日程` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="今天筛选">
            {[
              { key: 'all', label: '全部' },
              { key: 'personal', label: '日常' },
              { key: 'project', label: '项目' },
            ].map((item) => (
              <button
                key={item.key}
                role="tab"
                aria-selected={scope === item.key}
                onClick={() => setScope(item.key as any)}
                className={`rounded-md px-2.5 py-1 text-xs ${scope === item.key ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <Button size="sm" variant="outline" asChild>
            <Link to="/tasks">
              全部待办 <ChevronRight className="size-3.5" />
            </Link>
          </Button>
        </div>
      </header>

      {todayRes.loading && !data ? (
        <div className="space-y-2">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : todayRes.error && !data ? (
        <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {todayRes.error.code === 'offline' ? '当前离线，显示的是本地缓存；新的改动会排队等待补传。' : todayRes.error.message}
        </div>
      ) : (
        <>
          {data?.events?.length ? (
            <section className="rounded-xl border bg-card p-3">
              <h2 className="mb-2 flex items-center gap-1.5 px-1 text-sm font-medium">
                <CalendarDays className="size-4 text-muted-foreground" /> 今天的日程
              </h2>
              <ul className="space-y-1.5">
                {data.events.map((event) => (
                  <li key={`${event.uid}-${event.startAt}`} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent/40">
                    <span className="w-12 shrink-0 text-xs text-muted-foreground">{event.allDay ? '全天' : event.startTime}</span>
                    <Link to={`/calendar?focus=${event.uid}&date=${event.startDate}`} className="min-w-0 flex-1 truncate hover:underline">
                      {event.title}
                    </Link>
                    {event.location ? <span className="truncate text-xs text-muted-foreground">{event.location}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {overdue.length ? (
            <section className="rounded-xl border border-destructive/25 bg-destructive/[0.03] p-3">
              <h2 className="mb-2 flex items-center gap-1.5 px-1 text-sm font-medium text-destructive">
                <AlertTriangle className="size-4" /> 逾期（{overdue.length}）
              </h2>
              <div className="divide-y divide-border/60">
                {overdue.map((task) => (
                  <TaskRow key={task.uid} task={task} onChanged={bumpRefresh} showProject projectName={task.projectUid ? projectMap.get(task.projectUid) : undefined} />
                ))}
              </div>
            </section>
          ) : null}

          <section className="rounded-xl border bg-card p-3">
            <h2 className="mb-1 px-1 text-sm font-medium">今天要做（{planned.length}）</h2>
            <div className="divide-y divide-border/60">
              {planned.length ? (
                planned.map((task) => (
                  <TaskRow key={task.uid} task={task} onChanged={bumpRefresh} showProject projectName={task.projectUid ? projectMap.get(task.projectUid) : undefined} />
                ))
              ) : (
                <div className="px-1 py-6 text-center">
                  <p className="text-sm text-muted-foreground">今天还没有安排。</p>
                  <Button size="sm" variant="outline" className="mt-2" onClick={() => openAdd('task')}>
                    <Plus className="size-4" /> 加一条
                  </Button>
                </div>
              )}
            </div>
          </section>

          {completed.length ? (
            <details className="rounded-xl border bg-card p-3" open>
              <summary className="cursor-pointer px-1 text-sm font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-emerald-600" /> 今天完成（{completed.length}）
                </span>
              </summary>
              <div className="mt-2 divide-y divide-border/60">
                {completed.map((task) => (
                  <TaskRow key={task.uid} task={task} onChanged={bumpRefresh} />
                ))}
              </div>
            </details>
          ) : null}

          <p className="px-1 text-[11px] text-muted-foreground">
            没有日期的日常待办在
            <Link to="/tasks?scope=personal&dateFilter=nodate" className="mx-1 underline underline-offset-2">
              全部待办 · 日常 · 无日期
            </Link>
            里能找到。
          </p>
        </>
      )}
    </div>
  );
}
