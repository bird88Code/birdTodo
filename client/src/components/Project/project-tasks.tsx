import * as React from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, LayoutGrid, List, Plus, WifiOff } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TaskRow } from '@/components/Task/task-row';
import { Task, Project } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useApp } from '@/lib/app-context';
import { mutate } from '@/lib/offline';

type View = 'list' | 'board' | 'calendar';

export function ProjectTasks({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const { refreshKey, bumpRefresh, toast, user } = useApp();
  const [view, setView] = React.useState<View>('list');
  const [status, setStatus] = React.useState('open');
  const [name, setName] = React.useState('');

  const listRes = useApi<{ items: Task[] }>(
    '/tasks',
    { scope: 'project', projectUid: project.uid, status, limit: 200, sort: 'manual' },
    [project.uid, status, refreshKey]
  );
  const boardRes = useApi<any>('/projects/' + project.uid + '/board', undefined, [project.uid, refreshKey]);

  const addTask = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !name.trim()) return;
    try {
      await mutate(user.id, {
        type: 'task.create',
        entityType: 'task',
        entityUid: 'pending',
        payload: { name: name.trim(), projectUid: project.uid },
      });
      setName('');
      listRes.reload();
      boardRes.reload();
      bumpRefresh();
      onChanged();
      toast({ title: '已加入项目', description: name, tone: 'success' });
    } catch (err: any) {
      toast({ title: '添加失败', description: err?.message, tone: 'error' });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <form className="flex flex-1 items-center gap-2" onSubmit={addTask}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="在项目里加一条待办，回车保存" className="h-9" />
          <Button type="submit" size="sm" className="h-9" disabled={!name.trim()}>
            <Plus className="size-4" /> 添加
          </Button>
        </form>
        <div className="inline-flex rounded-lg bg-muted p-0.5">
          {[
            { key: 'list', label: '列表', icon: List },
            { key: 'board', label: '看板', icon: LayoutGrid },
            { key: 'calendar', label: '日历', icon: CalendarDays },
          ].map((item) => (
            <button
              key={item.key}
              onClick={() => setView(item.key as View)}
              aria-pressed={view === item.key}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs ${view === item.key ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
            >
              <item.icon className="size-3.5" /> {item.label}
            </button>
          ))}
        </div>
      </div>

      {view === 'list' ? (
        <>
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {[
              { key: 'open', label: '未完成' },
              { key: 'in_review', label: '待验收' },
              { key: 'done', label: '已完成' },
              { key: 'all', label: '全部' },
            ].map((f) => (
              <button
                key={f.key}
                onClick={() => setStatus(f.key)}
                className={`rounded-md px-2 py-1 ${status === f.key ? 'bg-accent font-medium' : 'text-muted-foreground'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {listRes.loading && !listRes.data ? (
            <Skeleton className="h-32 w-full" />
          ) : (listRes.data?.items ?? []).length ? (
            <div className="divide-y divide-border/60 rounded-xl border bg-card">
              {(listRes.data?.items ?? []).map((task) => (
                <div key={task.uid} className="px-1.5">
                  <TaskRow
                    task={task}
                    onChanged={() => {
                      listRes.reload();
                      boardRes.reload();
                      bumpRefresh();
                      onChanged();
                    }}
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">这个筛选下没有任务。</p>
          )}
        </>
      ) : view === 'board' ? (
        <ProjectBoard project={project} board={boardRes.data} loading={boardRes.loading} onChanged={() => {
          listRes.reload();
          boardRes.reload();
          bumpRefresh();
          onChanged();
        }} />
      ) : (
        <div className="rounded-xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">项目日历复用全局日历的数据，只筛选本项目。</p>
          <Button asChild size="sm" variant="outline" className="mt-2">
            <Link to={`/calendar?projectUid=${project.uid}&view=month`}>打开项目日历</Link>
          </Button>
        </div>
      )}
    </div>
  );
}

function ProjectBoard({
  project,
  board,
  loading,
  onChanged,
}: {
  project: Project;
  board: any;
  loading: boolean;
  onChanged: () => void;
}) {
  const { user, toast } = useApp();
  const [dragOver, setDragOver] = React.useState<string | null>(null);

  if (loading && !board) return <Skeleton className="h-64 w-full" />;
  if (!board) return <p className="text-sm text-muted-foreground">看板暂不可用。</p>;

  const move = async (task: Task, columnKey: string) => {
    if (!user) return;
    const actionMap: Record<string, string> = {
      not_started: 'reopen',
      in_progress: 'start',
      waiting: 'wait',
      in_review: 'in_review',
      done: 'complete',
    };
    const action = actionMap[columnKey];
    if (!action) return;
    try {
      await mutate(user.id, {
        type: 'task.transition',
        entityType: 'task',
        entityUid: task.uid,
        baseRevision: task.revision,
        payload: { uid: task.uid, action, baseRevision: task.revision, cascadeSubtasks: true },
      });
      onChanged();
      if (columnKey === 'in_review') {
        toast({ title: '已进入待验收', description: '交付时间已记录', tone: 'success' });
      }
    } catch (err: any) {
      toast({ title: '移动失败', description: err?.message, tone: 'error' });
    }
  };

  return (
    <div className="space-y-2">
      {board.wipLimit && board.columns.find((c: any) => c.key === 'in_progress')?.overLimit ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <WifiOff className="size-3.5" />
          进行中超过软上限（{board.wipLimit} 条）：仍然可以移动，但建议先收掉一条。
        </div>
      ) : null}
      <div className="grid gap-2 md:grid-cols-5">
        {board.columns.map((column: any) => (
          <div
            key={column.key}
            className={`rounded-xl border bg-muted/30 p-2 ${dragOver === column.key ? 'ring-2 ring-primary/40' : ''} ${column.overLimit ? 'border-amber-400' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(column.key);
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              const raw = e.dataTransfer.getData('application/workbench-task');
              if (!raw) return;
              const parsed = JSON.parse(raw);
              const task = column.items.concat(board.columns.flatMap((c: any) => c.items)).find((t: Task) => t.uid === parsed.uid);
              const candidates = board.columns.flatMap((c: any) => c.items) as Task[];
              const found = candidates.find((t) => t.uid === parsed.uid);
              if (found) void move(found, column.key);
              void task;
            }}
          >
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-xs font-medium">{column.label}</span>
              <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                {column.count}
              </Badge>
            </div>
            <div className="space-y-1.5">
              {column.items.map((task: Task) => (
                <div
                  key={task.uid}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('application/workbench-task', JSON.stringify({ uid: task.uid, revision: task.revision }))}
                  className="cursor-grab rounded-lg border bg-card p-2 text-xs shadow-sm active:cursor-grabbing"
                >
                  <Link to={`/task/${task.uid}`} className="block truncate font-medium hover:underline">
                    {task.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                    {task.dueDate ? <span>截止 {task.dueDate.slice(5)}</span> : null}
                    {task.deliveryAt ? <span className="text-amber-600">交付 {task.deliveryAt.slice(5, 10)}</span> : null}
                    {task.status === 'in_review' ? <span className="text-amber-600">待验收</span> : null}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {column.key !== 'done' ? (
                      <button className="rounded bg-muted px-1 py-0.5 text-[10px] hover:bg-accent" onClick={() => void move(task, 'done')}>
                        完成
                      </button>
                    ) : null}
                    {column.key !== 'in_review' ? (
                      <button className="rounded bg-muted px-1 py-0.5 text-[10px] hover:bg-accent" onClick={() => void move(task, 'in_review')}>
                        待验收
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              {!column.items.length ? <p className="px-1 py-3 text-center text-[10px] text-muted-foreground">空</p> : null}
            </div>
          </div>
        ))}
      </div>
      <p className="px-1 text-[11px] text-muted-foreground">
        拖动卡片或点卡片上的按钮都能改状态；进入「待验收」会记录一次交付时间。项目 {project.name} 的软上限可在概览里设置（当前 {board.wipLimit ?? '未设置'}）。
      </p>
    </div>
  );
}
