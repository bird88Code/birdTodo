import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpDown, CheckSquare, Filter, ListChecks, Plus, RotateCcw, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TaskRow } from '@/components/Task/task-row';
import { Task, Project } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useApp } from '@/lib/app-context';
import { useGlobalAdd } from '@/components/Shell/global-add';
import { mutate } from '@/lib/offline';
import { api } from '@/lib/api';

const SCOPES = [
  { key: 'all', label: '全部' },
  { key: 'personal', label: '日常' },
  { key: 'project', label: '项目' },
];

const DATE_FILTERS = [
  { key: 'none', label: '不限日期' },
  { key: 'nodate', label: '无日期' },
  { key: 'overdue', label: '过期' },
  { key: 'today', label: '今天' },
  { key: 'recurring', label: '重复' },
];

const STATUS_FILTERS = [
  { key: 'open', label: '未完成' },
  { key: 'in_review', label: '待验收' },
  { key: 'done', label: '已完成' },
  { key: 'history', label: '历史（完成/取消/归档）' },
  { key: 'all', label: '全部状态' },
];

export function AllTasksPage() {
  const [params, setParams] = useSearchParams();
  const { refreshKey, bumpRefresh, toast, user } = useApp();
  const { openAdd } = useGlobalAdd();

  const scope = (params.get('scope') as 'all' | 'personal' | 'project') || 'all';
  const status = params.get('status') || 'open';
  const dateFilter = params.get('dateFilter') || '';
  const projectUid = params.get('projectUid') || '';
  const tag = params.get('tag') || '';
  const q = params.get('q') || '';

  const [search, setSearch] = React.useState(q);
  const [selectMode, setSelectMode] = React.useState(false);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [lastBatch, setLastBatch] = React.useState<{ uids: string[]; op: any } | null>(null);

  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);
  const tasksRes = useApi<{ items: Task[]; nextCursor: string | null }>(
    '/tasks',
    {
      scope,
      status,
      dateFilter: dateFilter || undefined,
      projectUid: projectUid || undefined,
      tag: tag || undefined,
      q: q || undefined,
      sort: 'manual',
      limit: 200,
    },
    [scope, status, dateFilter, projectUid, tag, q, refreshKey]
  );

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  const tasks = tasksRes.data?.items ?? [];
  const projectMap = new Map((projectsRes.data?.items ?? []).map((p) => [p.uid, p.name]));

  const toggleSelect = (uid: string) =>
    setSelected((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));

  const runBatch = async (op: any, label: string) => {
    if (!user || !selected.length) return;
    try {
      const res = await mutate(user.id, {
        type: 'task.batch',
        entityType: 'task',
        entityUid: selected[0],
        payload: { uids: selected, op },
      });
      const response: any = res.response;
      const failed = response?.results?.filter((r: any) => !r.ok) ?? [];
      setLastBatch({ uids: selected, op });
      toast({
        title: `${label}：成功 ${selected.length - failed.length} 条`,
        description: failed.length ? `${failed.length} 条失败：${failed[0]?.error}` : undefined,
        tone: failed.length ? 'error' : 'success',
      });
      setSelected([]);
      bumpRefresh();
    } catch (err: any) {
      toast({ title: '批量操作失败', description: err?.message, tone: 'error' });
    }
  };

  const undoLast = async () => {
    if (!lastBatch || !user) return;
    const inverse =
      lastBatch.op.type === 'reschedule'
        ? { type: 'reschedule', date: null }
        : lastBatch.op.type === 'assignProject'
        ? { type: 'assignProject', projectUid: null }
        : null;
    if (!inverse) {
      toast({ title: '该操作不支持一键撤销', description: '可在任务详情里重新打开或改回原值', tone: 'default' });
      return;
    }
    await mutate(user.id, {
      type: 'task.batch',
      entityType: 'task',
      entityUid: lastBatch.uids[0],
      payload: { uids: lastBatch.uids, op: inverse },
    });
    toast({ title: '已撤销上次批量操作', tone: 'success' });
    setLastBatch(null);
    bumpRefresh();
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-3 py-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <ListChecks className="size-5" /> 全部待办
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {tasks.length} 条 · 与今天、项目页、日历引用的是同一条任务
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant={selectMode ? 'default' : 'outline'} onClick={() => setSelectMode((v) => !v)}>
            <CheckSquare className="size-4" /> 批量
          </Button>
          <Button size="sm" onClick={() => openAdd('task')}>
            <Plus className="size-4" /> 新增
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="范围">
          {SCOPES.map((item) => (
            <button
              key={item.key}
              role="tab"
              aria-selected={scope === item.key}
              onClick={() => update({ scope: item.key === 'all' ? null : item.key, projectUid: null })}
              className={`rounded-md px-3 py-1 text-xs ${scope === item.key ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <Select value={status} onValueChange={(value) => update({ status: value })}>
          <SelectTrigger className="h-8 w-[9.5rem] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((s) => (
              <SelectItem key={s.key} value={s.key}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={dateFilter || 'none'} onValueChange={(value) => update({ dateFilter: value === 'none' ? null : value })}>
          <SelectTrigger className="h-8 w-[8rem] text-xs">
            <SelectValue placeholder="日期" />
          </SelectTrigger>
          <SelectContent>
            {DATE_FILTERS.map((d) => (
              <SelectItem key={d.key} value={d.key}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={projectUid || 'none'} onValueChange={(value) => update({ projectUid: value === 'none' ? null : value, scope: value === 'none' ? null : 'project' })}>
          <SelectTrigger className="h-8 w-[10rem] text-xs">
            <SelectValue placeholder="项目" />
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

        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: search.trim() || null });
          }}
        >
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="标题或备注"
            className="h-8 w-40 text-xs"
            aria-label="按标题或备注过滤"
          />
          <Button size="icon" variant="ghost" className="size-8" type="submit" aria-label="应用搜索">
            <Filter className="size-3.5" />
          </Button>
        </form>

        {tag ? (
          <Badge variant="secondary" className="gap-1">
            #{tag}
            <button onClick={() => update({ tag: null })} aria-label="清除标签">
              <X className="size-3" />
            </button>
          </Badge>
        ) : null}
        {lastBatch ? (
          <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={undoLast}>
            <RotateCcw className="size-3.5" /> 撤销上次批量
          </Button>
        ) : null}
      </div>

      {selectMode && selected.length ? (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-background/95 p-2 shadow-sm backdrop-blur">
          <span className="text-xs text-muted-foreground">已选 {selected.length} 条</span>
          <Button size="sm" variant="outline" className="h-7" onClick={() => runBatch({ type: 'reschedule', date: today }, '改期到今天')}>
            今天
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            onClick={() => runBatch({ type: 'assignProject', projectUid }, projectUid ? '归入项目' : '取消项目归属')}
          >
            {projectUid ? '归入当前项目' : '取消项目归属'}
          </Button>
          <Button size="sm" variant="outline" className="h-7" onClick={() => runBatch({ type: 'complete' }, '标记完成')}>
            完成
          </Button>
          <Button size="sm" variant="outline" className="h-7" onClick={() => runBatch({ type: 'archive' }, '归档')}>
            归档
          </Button>
          <Button size="sm" variant="ghost" className="h-7" onClick={() => setSelected([])}>
            清除选择
          </Button>
        </div>
      ) : null}

      {tasksRes.loading && !tasks.length ? (
        <Skeleton className="h-40 w-full" />
      ) : tasksRes.error && !tasks.length ? (
        <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tasksRes.error.code === 'offline' ? '当前离线，暂未取到任务；已缓存的页面仍可浏览。' : tasksRes.error.message}
        </div>
      ) : tasks.length ? (
        <div className="divide-y divide-border/60 rounded-xl border bg-card">
          {tasks.map((task) => (
            <div key={task.uid} className="flex items-start gap-1 px-1.5">
              {selectMode ? (
                <Checkbox
                  className="mt-3 ml-1"
                  checked={selected.includes(task.uid)}
                  onCheckedChange={() => toggleSelect(task.uid)}
                  aria-label={`选择 ${task.name}`}
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <TaskRow task={task} onChanged={bumpRefresh} showProject projectName={task.projectUid ? projectMap.get(task.projectUid) : undefined} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <p className="text-sm font-medium">这个筛选下没有待办</p>
          <p className="mt-1 text-xs text-muted-foreground">
            不选项目和日期也能随手加一条，例如「买电池」，之后在「日常 · 无日期」里找回。
          </p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => openAdd('task')}>
            <Plus className="size-4" /> 新增待办
          </Button>
        </div>
      )}

      <p className="px-1 text-[11px] text-muted-foreground">
        同名任务只出现在一处，按状态与日期筛选后仍指向同一个 UID。
        想按项目看流程，去
        <Link to="/projects" className="mx-1 underline underline-offset-2">
          项目
        </Link>
        。
        <ArrowUpDown className="ml-1 inline size-3" />
      </p>
      <span className="hidden">{String(api)}</span>
    </div>
  );
}
