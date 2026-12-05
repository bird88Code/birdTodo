import * as React from 'react';
import { Link } from 'react-router-dom';
import { Archive, FolderKanban, LayoutGrid, List, Pin, Plus, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { api, Project } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useApp } from '@/lib/app-context';

const STATUS_LABELS: Record<string, string> = {
  not_started: '未开始',
  planned: '已计划',
  in_progress: '进行中',
  waiting: '等待',
  done: '已完成',
  cancelled: '已取消',
};

export function ProjectsPage() {
  const { refreshKey, bumpRefresh, toast, reloadPinned } = useApp();
  const [status, setStatus] = React.useState<string>('all');
  const [type, setType] = React.useState<string>('all');
  const [areaId, setAreaId] = React.useState<string>('all');
  const [sort, setSort] = React.useState<string>('updated');
  const [archived, setArchived] = React.useState(false);
  const [layout, setLayout] = React.useState<'grid' | 'list'>('grid');
  const [creating, setCreating] = React.useState(false);

  const res = useApi<{ items: Project[] }>(
    '/projects',
    {
      status: status === 'all' ? undefined : status,
      type: type === 'all' ? undefined : type,
      areaId: areaId === 'all' ? undefined : areaId,
      sort,
      includeArchived: archived,
      limit: 60,
    },
    [status, type, areaId, sort, archived, refreshKey]
  );
  const areasRes = useApi<{ items: { id: number; name: string }[] }>('/areas', undefined, [refreshKey]);

  const items = res.data?.items ?? [];

  const togglePin = async (project: Project) => {
    await api.post(`/projects/${project.uid}/pin`, { pinned: !project.pinned });
    await reloadPinned();
    res.reload();
    toast({ title: project.pinned ? '已取消固定' : '已固定到侧栏', description: project.name, tone: 'default' });
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 py-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <FolderKanban className="size-5" /> 项目
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">开发项目与长期业务用同一套模型；只有名称也能先建起来。</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="size-8" aria-label="刷新" onClick={() => res.reload()}>
            <RefreshCw className="size-3.5" />
          </Button>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> 新建项目
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[8.5rem] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            {Object.entries(STATUS_LABELS).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="h-8 w-[9.5rem] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部类型</SelectItem>
            <SelectItem value="delivery">有明确交付</SelectItem>
            <SelectItem value="ongoing">长期维护</SelectItem>
          </SelectContent>
        </Select>
        <Select value={areaId} onValueChange={setAreaId}>
          <SelectTrigger className="h-8 w-[8.5rem] text-xs">
            <SelectValue placeholder="全部领域" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部领域</SelectItem>
            {(areasRes.data?.items ?? []).map((area) => (
              <SelectItem key={area.id} value={String(area.id)}>
                {area.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={setSort}>
          <SelectTrigger className="h-8 w-[8rem] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="updated">最近更新</SelectItem>
            <SelectItem value="name">按名称</SelectItem>
            <SelectItem value="activity">按活动</SelectItem>
          </SelectContent>
        </Select>
        <Button variant={archived ? 'default' : 'outline'} size="sm" className="h-8" onClick={() => setArchived((v) => !v)}>
          <Archive className="size-3.5" /> 归档
        </Button>
        <div className="ml-auto inline-flex rounded-lg bg-muted p-0.5">
          <button
            className={`rounded-md px-2 py-1 ${layout === 'grid' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}
            onClick={() => setLayout('grid')}
            aria-label="卡片"
          >
            <LayoutGrid className="size-3.5" />
          </button>
          <button
            className={`rounded-md px-2 py-1 ${layout === 'list' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}
            onClick={() => setLayout('list')}
            aria-label="列表"
          >
            <List className="size-3.5" />
          </button>
        </div>
      </div>

      {res.loading && !items.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : items.length ? (
        <div className={layout === 'grid' ? 'grid gap-3 md:grid-cols-2' : 'space-y-2'}>
          {items.map((project) => (
            <div key={project.uid} className="group rounded-xl border bg-card p-4 transition hover:shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Link to={`/project/${project.uid}`} className="truncate text-sm font-semibold hover:underline">
                      {project.name}
                    </Link>
                    {project.pinned ? <Pin className="size-3.5 text-primary" /> : null}
                    {project.archivedAt ? (
                      <Badge variant="outline" className="h-4 px-1 text-[10px]">
                        已归档
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{project.description || '还没有简介'}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Badge variant="secondary" className="h-5 text-[10px]">
                    {project.type === 'ongoing' ? '长期' : '交付'}
                  </Badge>
                  <Button variant="ghost" size="icon" className="size-7" aria-label="固定" onClick={() => void togglePin(project)}>
                    <Pin className={`size-3.5 ${project.pinned ? 'text-primary' : ''}`} />
                  </Button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span>{STATUS_LABELS[project.status] ?? project.status}</span>
                <span>未完成 {project.openCount ?? 0}</span>
                {project.reviewCount ? <span className="text-amber-600">待验收 {project.reviewCount}</span> : null}
                <span>完成 {project.doneCount ?? 0}</span>
                {project.overdueCount ? <span className="text-destructive">逾期 {project.overdueCount}</span> : null}
              </div>
              {project.progress !== undefined && project.type === 'delivery' ? (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${project.progress}%` }} />
                </div>
              ) : null}
              {project.nextStep ? (
                <p className="mt-2 truncate text-xs">
                  <span className="text-muted-foreground">下一步：</span>
                  {project.nextStep.uid ? (
                    <Link to={`/task/${project.nextStep.uid}`} className="hover:underline">
                      {project.nextStep.name}
                    </Link>
                  ) : (
                    project.nextStep.name
                  )}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <p className="text-sm font-medium">还没有项目</p>
          <p className="mt-1 text-xs text-muted-foreground">先建一个只有名称的小项目，任务和资料之后再加。</p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> 新建项目
          </Button>
        </div>
      )}

      <CreateProjectDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={() => {
          res.reload();
          bumpRefresh();
        }}
      />
    </div>
  );
}

export function CreateProjectDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (uid: string) => void;
}) {
  const { toast } = useApp();
  const templates = useApi<{ projects: any[] }>('/note-templates', undefined, [open]);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [templateKey, setTemplateKey] = React.useState('none');
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const res = await api.post<any>('/projects', {
        name: name.trim(),
        description,
        templateKey: templateKey === 'none' ? undefined : templateKey,
      });
      setName('');
      setDescription('');
      setTemplateKey('none');
      onOpenChange(false);
      toast({ title: '项目已创建', description: res.project.name, tone: 'success' });
      onCreated(res.project.uid);
    } catch (err: any) {
      toast({ title: '创建失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>新建项目</DialogTitle>
          <DialogDescription>选模板会预填简介与资料骨架，不选也能直接从名称开始。</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="project-name">名称</Label>
            <Input id="project-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：像素农场小游戏" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="project-desc">简介（可选）</Label>
            <Textarea id="project-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>模板</Label>
            <Select value={templateKey} onValueChange={setTemplateKey}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">不用模板</SelectItem>
                {(templates.data?.projects ?? []).map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.name}（{t.type === 'ongoing' ? '长期业务' : '有交付'}）
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || !name.trim()}>
              创建
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
