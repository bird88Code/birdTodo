import * as React from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RotateCcw, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Task } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useApp } from '@/lib/app-context';
import { mutate } from '@/lib/offline';

export function TrashPage() {
  const { user, toast, refreshKey, bumpRefresh } = useApp();
  const res = useApi<{ tasks: Task[] }>('/tasks/trash', undefined, [refreshKey]);
  const [busy, setBusy] = React.useState<string | null>(null);

  const restore = async (task: Task) => {
    if (!user) return;
    setBusy(task.uid);
    try {
      const result = await mutate(user.id, {
        type: 'task.transition',
        entityType: 'task',
        entityUid: task.uid,
        baseRevision: task.revision,
        payload: { uid: task.uid, action: 'restore', baseRevision: task.revision },
      });
      toast({ title: result.queued ? '已恢复（待同步）' : '已恢复', description: task.name, tone: 'success' });
      bumpRefresh();
      res.reload();
    } catch (err: any) {
      toast({ title: '恢复失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const tasks = res.data?.tasks ?? [];

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 py-2">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Trash2 className="size-5 text-muted-foreground" /> 回收站
        </h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          删除的待办会先落到这里，可以随时恢复；这里只显示最近 100 条。
        </p>
      </header>

      {res.loading && !res.data ? (
        <Skeleton className="h-40 w-full" />
      ) : !tasks.length ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">回收站是空的。</div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {tasks.map((task) => (
            <li key={task.uid} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-muted-foreground line-through">{task.name}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span>删除于 {task.deletedAt ? new Date(task.deletedAt).toLocaleString() : '—'}</span>
                  <Badge variant="outline" className="h-4 px-1 text-[10px]">
                    {task.statusLabel}
                  </Badge>
                  {task.dueDate ? <span>截止 {task.dueDate.slice(5)}</span> : null}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => restore(task)} disabled={busy === task.uid}>
                {busy === task.uid ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />} 恢复
              </Button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-[11px] text-muted-foreground">
        想彻底清理？在数据库层按 <code>deleted_at</code> 清理，步骤见{' '}
        <Link to="/settings" className="underline underline-offset-2">
          设置 · 备份
        </Link>{' '}
        里的说明。
      </p>
    </div>
  );
}
