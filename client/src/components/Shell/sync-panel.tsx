import * as React from 'react';
import { AlertTriangle, ArrowRight, Check, Copy, RefreshCw, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { useApp } from '@/lib/app-context';
import { api } from '@/lib/api';
import { listQueue, QueuedMutation, removeConflict, removeQueued } from '@/lib/offline';

/**
 * 同步面板：显示待同步队列与冲突（本机内容 / 已同步内容），
 * 用户可以保留服务器版、把本机内容存为草稿，或确认后用当前内容覆盖。
 */
export function SyncPanel() {
  const { user, conflicts, pendingCount, syncNow, toast, bumpRefresh, online } = useApp();
  const [open, setOpen] = React.useState(false);
  const [queue, setQueue] = React.useState<QueuedMutation[]>([]);

  React.useEffect(() => {
    if (!user) return;
    void listQueue(user.id).then(setQueue);
  }, [user, pendingCount, conflicts.length]);

  if (!user) return null;

  const reload = async () => {
    setQueue(await listQueue(user.id));
    await syncNow();
  };

  const keepServer = async (mutationId: string) => {
    await removeQueued(mutationId);
    await removeConflict(mutationId);
    toast({ title: '已采用服务器版本', tone: 'default' });
    bumpRefresh();
    await reload();
  };

  const forceLocal = async (conflict: (typeof conflicts)[number]) => {
    const server = (conflict.server || {}) as any;
    const serverRevision = server.revision;
    const local = (conflict.local || {}) as any;
    try {
      await api.post('/sync/mutations', {
        mutations: [
          {
            mutationId: `${conflict.mutationId}-retry-${Date.now()}`,
            type: 'task.update',
            payload: {
              uid: conflict.entityUid,
              name: local.name,
              note: local.note,
              start: local.startDate ?? undefined,
              due: local.dueDate ?? undefined,
              baseRevision: typeof serverRevision === 'number' ? serverRevision : undefined,
            },
          },
        ],
      });
      await removeConflict(conflict.mutationId);
      await removeQueued(conflict.mutationId);
      toast({ title: '已用本机内容覆盖', tone: 'success' });
      bumpRefresh();
      await reload();
    } catch (err: any) {
      toast({ title: '覆盖失败', description: err?.message, tone: 'error' });
    }
  };

  const saveAsDraft = async (conflict: (typeof conflicts)[number]) => {
    const key = `conflict-draft:${conflict.entityUid}:${Date.now()}`;
    localStorage.setItem(key, JSON.stringify(conflict.local, null, 2));
    await removeConflict(conflict.mutationId);
    await removeQueued(conflict.mutationId);
    toast({ title: '本机内容已保存为草稿', description: `键：${key}`, tone: 'default' });
    await reload();
  };

  return (
    <>
      {!online || pendingCount || conflicts.length ? (
        <div className="fixed bottom-24 right-3 z-30 md:bottom-4">
          <Button
            size="sm"
            variant={conflicts.length ? 'destructive' : 'outline'}
            className="shadow-sm"
            onClick={() => {
              void reload();
              setOpen(true);
            }}
            aria-label="同步状态"
          >
            {conflicts.length ? <AlertTriangle className="size-4" /> : <RefreshCw className="size-4" />}
            <span className="ml-2 hidden sm:inline">
              {conflicts.length
                ? `${conflicts.length} 项冲突`
                : pendingCount
                  ? `${pendingCount} 项待同步`
                  : '离线'}
            </span>
          </Button>
        </div>
      ) : null}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>同步状态</SheetTitle>
            <SheetDescription>离线录入会按顺序补传；两端改同一条时由你选择保留哪一版。</SheetDescription>
          </SheetHeader>

          <div className="mt-4 space-y-4 overflow-auto pb-6">
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
                待同步 <Badge variant="secondary">{queue.length}</Badge>
              </h3>
              {queue.length === 0 ? (
                <p className="text-sm text-muted-foreground">没有待同步的改动。</p>
              ) : (
                <ul className="space-y-2">
                  {queue.map((item) => (
                    <li key={item.mutationId} className="rounded-lg border p-2.5 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{kindLabel(item.type)}</span>
                        <span className="text-xs text-muted-foreground">{new Date(item.createdAt).toLocaleTimeString()}</span>
                      </div>
                      <p className="mt-1 truncate text-muted-foreground">{previewOf(item)}</p>
                      {item.lastError ? <p className="mt-1 text-xs text-destructive">{item.lastError}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
                冲突 <Badge variant={conflicts.length ? 'destructive' : 'secondary'}>{conflicts.length}</Badge>
              </h3>
              {conflicts.length === 0 ? (
                <p className="text-sm text-muted-foreground">没有版本冲突。</p>
              ) : (
                <ul className="space-y-3">
                  {conflicts.map((conflict) => (
                    <li key={conflict.mutationId} className="rounded-lg border p-3">
                      <p className="text-sm font-medium">{conflict.message}</p>
                      <div className="mt-2 grid gap-2 md:grid-cols-2">
                        <div className="rounded-md bg-muted/60 p-2">
                          <div className="mb-1 text-xs text-muted-foreground">本机内容</div>
                          <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words text-xs">
                            {JSON.stringify(conflict.local, null, 2)}
                          </pre>
                        </div>
                        <div className="rounded-md bg-muted/60 p-2">
                          <div className="mb-1 text-xs text-muted-foreground">已同步内容</div>
                          <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words text-xs">
                            {JSON.stringify(conflict.server, null, 2)}
                          </pre>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => void keepServer(conflict.mutationId)}>
                          <Check className="size-3.5" /> 采用服务器版
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void saveAsDraft(conflict)}>
                          <Copy className="size-3.5" /> 本机存为草稿
                        </Button>
                        <Button size="sm" onClick={() => void forceLocal(conflict)}>
                          <ArrowRight className="size-3.5" /> 用本机覆盖
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void reload();
                }}
              >
                <RefreshCw className="size-3.5" /> 立即重试
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  if (!user) return;
                  for (const item of queue) await removeQueued(item.mutationId);
                  toast({ title: '已清空待同步队列', tone: 'default' });
                  await reload();
                }}
              >
                <Trash2 className="size-3.5" /> 清空队列
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">提示：清空队列会丢弃未上传的本地改动；如需保留，请先复制上面的内容。</p>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function kindLabel(type: string) {
  const map: Record<string, string> = {
    'task.create': '新建待办',
    'task.update': '修改待办',
    'task.transition': '待办状态',
    'task.batch': '批量操作',
    'project.create': '新建项目',
    'project.update': '修改项目',
    'project.pin': '固定项目',
    'inbox.create': '新增灵感',
    'inbox.update': '修改灵感',
    'inbox.convert': '灵感转换',
    'note.create': '新增资料',
    'note.update': '修改资料',
    'event.create': '新建日程',
    'event.update': '修改日程',
  };
  return map[type] || type;
}

function previewOf(item: QueuedMutation) {
  const payload: any = item.payload || {};
  return payload.name || payload.title || payload.content || payload.uid || item.entityUid;
}
