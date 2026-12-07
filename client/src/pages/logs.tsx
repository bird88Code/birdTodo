import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CalendarDays,
  CheckCircle2,
  FileText,
  FolderKanban,
  Lightbulb,
  ListTodo,
  RefreshCw,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/use-api';
import { useApp } from '@/lib/app-context';
import { cn } from '@/lib/utils';

interface ChangeItem {
  seq: number;
  entityType: string;
  entityUid: string;
  op: string;
  revision: number | null;
  payload: any;
  actor: string;
  createdAt: string;
}

const ENTITY_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; tone: string }> = {
  task: { label: '待办', icon: ListTodo, tone: 'bg-[#e8edff] text-[#15399e]' },
  project: { label: '项目', icon: FolderKanban, tone: 'bg-[#e1eee7] text-[#235f40]' },
  note: { label: '笔记', icon: FileText, tone: 'bg-[#efe9fa] text-[#6d4796]' },
  inbox: { label: '灵感', icon: Lightbulb, tone: 'bg-[#faefce] text-[#8f4610]' },
  event: { label: '日程', icon: CalendarDays, tone: 'bg-[#e7eefc] text-[#2c56c9]' },
  feed: { label: '日历订阅', icon: CalendarDays, tone: 'bg-[#e7eefc] text-[#2c56c9]' },
};

const OP_LABELS: Record<string, string> = {
  create: '创建',
  update: '更新',
  delete: '删除',
  transition: '状态变更',
  convert: '转成',
  restore: '恢复',
  archive: '归档',
  complete: '完成',
};

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'task', label: '待办' },
  { key: 'project', label: '项目' },
  { key: 'note', label: '笔记' },
  { key: 'inbox', label: '灵感' },
];

export function LogsPage() {
  const { refreshKey, bumpRefresh } = useApp();
  const [filter, setFilter] = React.useState('all');
  const res = useApi<{ items: ChangeItem[]; hasMore: boolean }>('/changes', { after: 0, limit: 500 }, [refreshKey]);

  const changes = React.useMemo(() => {
    const items = [...(res.data?.items ?? [])].reverse();
    return (filter === 'all' ? items : items.filter((item) => item.entityType === filter)).slice(0, 200);
  }, [res.data, filter]);

  const groups = React.useMemo(() => {
    const map = new Map<string, ChangeItem[]>();
    for (const item of changes) {
      const day = item.createdAt.slice(0, 10);
      const list = map.get(day) ?? [];
      list.push(item);
      map.set(day, list);
    }
    return [...map.entries()];
  }, [changes]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 py-2">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-[-0.03em]">
            <Activity className="size-6 text-[#2047bd]" /> 日志
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">每一次创建、更新、完成和恢复，都留在同一条时间线上。</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => { res.reload(); bumpRefresh(); }}>
          <RefreshCw className={cn('size-4', res.loading && 'animate-spin')} /> 刷新
        </Button>
      </header>

      <div className="scrollbar-none flex gap-1 overflow-x-auto rounded-xl bg-muted p-0.5">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={cn(
              'shrink-0 rounded-lg px-3 py-1.5 text-xs transition-colors',
              filter === item.key ? 'bg-background font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {res.loading && !res.data ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : groups.length ? (
        <div className="space-y-6">
          {groups.map(([day, items]) => (
            <section key={day}>
              <div className="mb-2 flex items-baseline gap-2">
                <h2 className="text-sm font-semibold">{formatDay(day)}</h2>
                <span className="text-[11px] text-muted-foreground">{items.length} 条</span>
              </div>
              <div className="overflow-hidden rounded-2xl border bg-card">
                {items.map((item, index) => (
                  <LogRow key={item.seq} item={item} last={index === items.length - 1} />
                ))}
              </div>
            </section>
          ))}
          {res.data?.hasMore ? (
            <p className="text-center text-[11px] text-muted-foreground">当前显示最近 500 条变更中的一部分。</p>
          ) : null}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed bg-card/60 p-10 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[#e8edff] text-[#15399e]">
            <Activity className="size-6" />
          </span>
          <p className="mt-3 text-sm font-semibold">还没有日志</p>
          <p className="mt-1 text-xs text-muted-foreground">新建或改动一条待办后，这里会出现第一条记录。</p>
        </div>
      )}
    </div>
  );
}

function LogRow({ item, last }: { item: ChangeItem; last: boolean }) {
  const meta = ENTITY_META[item.entityType] || { label: item.entityType, icon: CheckCircle2, tone: 'bg-muted text-muted-foreground' };
  const Icon = meta.icon;
  const title =
    item.payload?.title ||
    item.payload?.name ||
    item.payload?.content ||
    (Array.isArray(item.payload?.fields) ? item.payload.fields.slice(0, 3).join('、') : '') ||
    (item.op === 'create' ? `新${meta.label}` : `${meta.label}变更`);
  const href = hrefFor(item);

  const content = (
    <div className="flex min-w-0 items-center gap-3 px-3 py-3">
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', meta.tone)}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-xs font-semibold">{meta.label}</span>
          <span className="shrink-0 text-[11px] text-muted-foreground">{OP_LABELS[item.op] || item.op}</span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">{String(title)}</span>
        </div>
        <p className="mt-0.5 truncate text-[10px] text-muted-foreground/70">{item.actor === 'user' || !item.actor ? '我' : item.actor}</p>
      </div>
      <time className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{formatTime(item.createdAt)}</time>
    </div>
  );

  return (
    <div className={cn(!last && 'border-b')}>
      {href ? (
        <Link to={href} className="block min-w-0 transition-colors hover:bg-accent/50">
          {content}
        </Link>
      ) : (
        content
      )}
    </div>
  );
}

function hrefFor(item: ChangeItem) {
  if (item.entityType === 'task') return `/task/${item.entityUid}`;
  if (item.entityType === 'project') return `/project/${item.entityUid}`;
  if (item.entityType === 'note') return `/note/${item.entityUid}`;
  if (item.entityType === 'inbox') return '/inbox';
  if (item.entityType === 'event') {
    const date = item.payload?.date || item.payload?.startDate || item.createdAt.slice(0, 10);
    return `/calendar?date=${date}`;
  }
  return null;
}

function formatDay(day: string) {
  const date = new Date(`${day}T12:00:00`);
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function formatTime(value: string) {
  const date = new Date(value);
  return `${`${date.getHours()}`.padStart(2, '0')}:${`${date.getMinutes()}`.padStart(2, '0')}`;
}
