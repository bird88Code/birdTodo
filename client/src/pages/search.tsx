import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileText, FolderKanban, Lightbulb, ListTodo, Search } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi, useDebounced } from '@/lib/use-api';

interface SearchResult {
  type: 'task' | 'project' | 'inbox' | 'note' | 'resource';
  uid: string;
  title: string;
  snippet?: string;
  projectUid?: string | null;
  meta?: Record<string, string>;
}

const TYPE_LABELS: Record<string, string> = {
  task: '待办',
  project: '项目',
  inbox: '灵感',
  note: '资料',
  resource: '附件',
};

const TYPE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  task: ListTodo,
  project: FolderKanban,
  inbox: Lightbulb,
  note: FileText,
  resource: FileText,
};

function hrefFor(item: SearchResult) {
  if (item.type === 'project') return `/project/${item.uid}`;
  if (item.type === 'inbox') return `/inbox?focus=${item.uid}`;
  if (item.type === 'note') return `/note/${item.uid}`;
  if (item.type === 'resource') return String(item.meta?.url || `/project/${item.projectUid}`);
  return `/task/${item.uid}`;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') || '';
  const [q, setQ] = React.useState(initial);
  const [type, setType] = React.useState<'all' | SearchResult['type']>('all');
  const debounced = useDebounced(q.trim(), 250);

  React.useEffect(() => {
    if (initial !== q && !params.get('q')) setQ(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const res = useApi<{ items: SearchResult[]; total?: number }>(
    debounced ? '/search' : null,
    { q: debounced, type, limit: 50 },
    [debounced, type]
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = new URLSearchParams(params);
    if (q.trim()) next.set('q', q.trim());
    else next.delete('q');
    setParams(next, { replace: true });
  };

  const items = res.data?.items ?? [];
  const grouped = items.reduce<Record<string, SearchResult[]>>((acc, item) => {
    (acc[item.type] ||= []).push(item);
    return acc;
  }, {});

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 py-2">
      <form onSubmit={submit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜任务、项目、灵感、资料…"
            className="pl-8"
            autoFocus
          />
        </div>
        <Button type="submit">搜索</Button>
      </form>

      <div className="flex flex-wrap gap-1">
        {(['all', 'task', 'project', 'inbox', 'note'] as const).map((key) => (
          <button
            key={key}
            onClick={() => setType(key)}
            className={`rounded-full border px-2.5 py-1 text-xs ${
              type === key ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-muted-foreground'
            }`}
          >
            {key === 'all' ? '全部' : TYPE_LABELS[key]}
          </button>
        ))}
      </div>

      {!debounced ? (
        <p className="py-10 text-center text-sm text-muted-foreground">输入关键词开始搜索；只搜当前账号的数据。</p>
      ) : res.loading && !res.data ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : !items.length ? (
        <p className="py-10 text-center text-sm text-muted-foreground">没有找到「{debounced}」相关的内容。</p>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">共 {items.length} 条结果</p>
          {Object.entries(grouped).map(([groupKey, group]) => {
            const Icon = TYPE_ICONS[groupKey] || FileText;
            return (
              <section key={groupKey} className="rounded-xl border bg-card">
                <h2 className="flex items-center gap-1.5 border-b px-3 py-2 text-xs font-medium text-muted-foreground">
                  <Icon className="size-3.5" /> {TYPE_LABELS[groupKey] || groupKey}（{group.length}）
                </h2>
                <ul className="divide-y">
                  {group.map((item) => (
                    <li key={`${item.type}-${item.uid}`}>
                      <Link to={hrefFor(item)} className="block px-3 py-2 hover:bg-accent/40">
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
                          {item.meta?.status ? (
                            <Badge variant="outline" className="h-4 px-1 text-[10px]">
                              {item.meta.status}
                            </Badge>
                          ) : null}
                        </div>
                        {item.snippet ? (
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.snippet}</p>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
