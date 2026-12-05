import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, ArrowUpRight, Clock, Lightbulb, Link2, MoreHorizontal, Pin, Plus, Send, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api, InboxItem, Project } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useApp } from '@/lib/app-context';
import { mutate, newClientUid } from '@/lib/offline';

const FILTERS = [
  { key: 'inbox', label: '未整理' },
  { key: 'converted', label: '已转化' },
  { key: 'archived', label: '已归档' },
  { key: 'all', label: '全部' },
];

export function InboxPage() {
  const [params, setParams] = useSearchParams();
  const { refreshKey, bumpRefresh, toast, user } = useApp();
  const status = params.get('status') || 'inbox';
  const [content, setContent] = React.useState('');
  const [link, setLink] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [convert, setConvert] = React.useState<{ item: InboxItem; mode: 'project' | 'task' | 'project_note' } | null>(null);

  const listRes = useApi<{ items: InboxItem[] }>('/inbox', { status, limit: 100 }, [status, refreshKey]);
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || (!content.trim() && !link.trim())) return;
    setBusy(true);
    const uid = newClientUid('i');
    try {
      const res = await mutate(user.id, {
        type: 'inbox.create',
        entityType: 'inbox',
        entityUid: uid,
        payload: { uid, content: content.trim(), link: link.trim() || null },
        optimistic: { kind: 'inbox', snapshot: { uid, content: content.trim() } },
      });
      setContent('');
      setLink('');
      if (res.queued) toast({ title: '已本地保存', description: '联网后自动补传', tone: 'default' });
      bumpRefresh();
      if (status !== 'inbox') {
        const next = new URLSearchParams(params);
        next.delete('status');
        setParams(next, { replace: true });
      }
    } catch (err: any) {
      toast({ title: '保存失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const patch = async (item: InboxItem, body: any, label: string) => {
    try {
      await api.patch(`/inbox/${item.uid}`, { ...body, baseRevision: item.revision });
      toast({ title: label, tone: 'success' });
      bumpRefresh();
    } catch (err: any) {
      toast({ title: '操作失败', description: err?.message, tone: 'error' });
    }
  };

  const remove = async (item: InboxItem) => {
    if (!window.confirm('删除这条灵感？已转化的目标记录不会删除。')) return;
    await api.del(`/inbox/${item.uid}`);
    toast({ title: '已删除', tone: 'default' });
    bumpRefresh();
  };

  const unlink = async (item: InboxItem, targetType: string, targetUid: string) => {
    await api.post(`/inbox/${item.uid}/unlink`, { targetType, targetUid });
    toast({ title: '已解除关联，灵感恢复为未整理', tone: 'success' });
    bumpRefresh();
  };

  const items = listRes.data?.items ?? [];

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 py-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Lightbulb className="size-5 text-amber-500" /> 灵感
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">先记一句话，之后再决定它去哪。原文与附件一直保留。</p>
        </div>
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="灵感筛选">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={status === f.key}
              onClick={() => {
                const next = new URLSearchParams(params);
                if (f.key === 'inbox') next.delete('status');
                else next.set('status', f.key);
                setParams(next, { replace: true });
              }}
              className={`rounded-md px-2.5 py-1 text-xs ${status === f.key ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </header>

      <form onSubmit={submit} className="rounded-xl border bg-card p-3">
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={3}
          placeholder="想到什么就写什么，一句话也行…（Ctrl/⌘ + Enter 保存）"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit(e as any);
          }}
          aria-label="灵感内容"
        />
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="参考链接（可选）" className="h-9 pl-8" aria-label="参考链接" />
          </div>
          <Button type="submit" disabled={busy || (!content.trim() && !link.trim())} size="sm" className="h-9">
            <Send className="size-4" /> 记下
          </Button>
        </div>
      </form>

      {listRes.loading && !items.length ? (
        <Skeleton className="h-40 w-full" />
      ) : items.length ? (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.uid} className="rounded-xl border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.pinned ? <Pin className="size-3.5 text-primary" /> : null}
                    <Badge variant={item.status === 'converted' ? 'secondary' : 'outline'} className="h-4 px-1.5 text-[10px]">
                      {item.status === 'converted' ? '已转化' : item.status === 'archived' ? '已归档' : '未整理'}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {new Date(item.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {item.status === 'converted' && item.convertedUid ? (
                      <Link
                        to={
                          item.convertedType === 'project'
                            ? `/project/${item.convertedUid}`
                            : item.convertedType === 'task'
                            ? `/task/${item.convertedUid}`
                            : `/note/${item.convertedUid}`
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                      >
                        打开目标 <ArrowUpRight className="size-3" />
                      </Link>
                    ) : null}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.content || item.title}</p>
                  {item.link ? (
                    <a href={item.link} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                      <Link2 className="size-3" /> 来源链接
                    </a>
                  ) : null}
                  {item.links?.length ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.links.map((l) => (
                        <button
                          key={`${l.targetType}-${l.targetUid}`}
                          className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent"
                          onClick={() => void unlink(item, l.targetType, l.targetUid)}
                          title="点击解除关联"
                        >
                          {l.targetType === 'project' ? '项目' : l.targetType === 'task' ? '待办' : '资料'} · 解除
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-7" aria-label="灵感操作">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onSelect={() => setConvert({ item, mode: 'project' })}>转成项目</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setConvert({ item, mode: 'task' })}>转成待办</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setConvert({ item, mode: 'project_note' })}>归入已有项目</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => void patch(item, { pinned: !item.pinned }, item.pinned ? '已取消置顶' : '已置顶')}>
                      <Pin className="size-4" /> {item.pinned ? '取消置顶' : '置顶'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void patch(item, { status: item.status === 'archived' ? 'inbox' : 'archived' }, item.status === 'archived' ? '已恢复' : '已归档')}>
                      <Archive className="size-4" /> {item.status === 'archived' ? '恢复为未整理' : '归档'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void remove(item)}>
                      <Trash2 className="size-4 text-destructive" /> 删除
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <p className="text-sm font-medium">还没有灵感</p>
          <p className="mt-1 text-xs text-muted-foreground">上面写一句就行，不需要标题。</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => setContent('')}>
            <Plus className="size-4" /> 写一句
          </Button>
        </div>
      )}

      <ConvertDialog
        state={convert}
        projects={projectsRes.data?.items ?? []}
        onClose={() => setConvert(null)}
        onDone={(targetHref) => {
          setConvert(null);
          listRes.reload();
          bumpRefresh();
          if (targetHref) toast({ title: '已转换', description: targetHref, tone: 'success' });
        }}
      />
      <p className="flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
        <Clock className="size-3" /> 转换动作会保留原文、链接与附件，并记录来源；重复点击只返回同一个结果。
      </p>
    </div>
  );
}

function ConvertDialog({
  state,
  projects,
  onClose,
  onDone,
}: {
  state: { item: InboxItem; mode: 'project' | 'task' | 'project_note' } | null;
  projects: Project[];
  onClose: () => void;
  onDone: (href?: string) => void;
}) {
  const { toast } = useApp();
  const [title, setTitle] = React.useState('');
  const [projectUid, setProjectUid] = React.useState('none');
  const [date, setDate] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!state) return;
    const firstLine = (state.item.content || state.item.title || '').split('\n')[0].slice(0, 60);
    setTitle(firstLine || '未命名');
    setProjectUid('none');
    setDate('');
  }, [state]);

  if (!state) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const type = state.mode === 'project_note' ? 'project_note' : state.mode;
      const res = await api.post<any>(`/inbox/${state.item.uid}/convert`, {
        type,
        title: title.trim(),
        projectUid: type === 'project_note' ? (projectUid === 'none' ? null : projectUid) : state.mode === 'task' ? (projectUid === 'none' ? null : projectUid) : undefined,
        date: state.mode === 'task' && date ? date : undefined,
        baseRevision: state.item.revision,
      });
      const href = res.targetType === 'project' ? `/project/${res.targetUid}` : res.targetType === 'task' ? `/task/${res.targetUid}` : `/note/${res.targetUid}`;
      onDone(res.converted ? href : undefined);
      if (!res.converted) toast({ title: '这条灵感已经转换过', description: '返回的是上一次的结果', tone: 'default' });
    } catch (err: any) {
      toast({ title: '转换失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {state.mode === 'project' ? '转成项目' : state.mode === 'task' ? '转成待办' : '归入已有项目'}
          </DialogTitle>
        </DialogHeader>
        <form className="space-y-3" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="convert-title">{state.mode === 'project' ? '项目名称' : '标题'}</Label>
            <Input id="convert-title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </div>
          {state.mode !== 'project' ? (
            <div className="space-y-1.5">
              <Label>目标项目</Label>
              <Select value={projectUid} onValueChange={setProjectUid}>
                <SelectTrigger>
                  <SelectValue placeholder="选择项目" />
                </SelectTrigger>
                <SelectContent>
                  {state.mode === 'task' ? <SelectItem value="none">不归属项目（日常待办）</SelectItem> : null}
                  {projects.map((p) => (
                    <SelectItem key={p.uid} value={p.uid}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {state.mode === 'task' ? (
            <div className="space-y-1.5">
              <Label htmlFor="convert-date">安排到（可选）</Label>
              <Input id="convert-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={busy || !title.trim() || (state.mode === 'project_note' && projectUid === 'none')}>
              确定
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
