import * as React from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  ChevronsUpDown,
  ClipboardCopy,
  FileText,
  History,
  Lightbulb,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Sparkles,
  Target,
  Upload,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { TaskRow } from '@/components/Task/task-row';
import { ProjectTasks } from '@/components/Project/project-tasks';
import { DraftReviewDialog } from '@/components/Project/draft-review';
import { useApi } from '@/lib/use-api';
import { api, Note, Project, Task } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { mutate, newClientUid } from '@/lib/offline';

const STATUS_LABELS: Record<string, string> = {
  not_started: '未开始',
  planned: '已计划',
  in_progress: '进行中',
  waiting: '等待中',
  done: '已完成',
  cancelled: '已取消',
};

const NOTE_TYPE_LABELS: Record<string, string> = {
  overview: '简介',
  spec: '功能',
  workflow: '流程',
  review: '总结',
  output: '产出',
  asset: '资产',
  note: '内容',
};

const ENTITY_LABELS: Record<string, string> = {
  project: '项目',
  note: '笔记',
  task: '待办',
  inbox: '灵感',
  feed: '日历订阅',
};

const OP_LABELS: Record<string, string> = {
  create: '创建',
  update: '更新',
  delete: '删除',
  transition: '状态变更',
  convert: '转化',
  restore: '恢复',
};

const TABS = [
  { key: 'overview', label: '概览' },
  { key: 'tasks', label: '待办' },
  { key: 'docs', label: '内容' },
  { key: 'outputs', label: '产出' },
  { key: 'assets', label: '资产' },
  { key: 'reviews', label: '总结' },
  { key: 'settings', label: '配置' },
];

interface ProjectDetail {
  project: Project;
  openTasks: Task[];
  recentNotes: Note[];
  activity: { seq: number; entityType: string; entityUid: string; op: string; actor: string; createdAt: string }[];
  wip: { limit: number | null; count: number; overLimit: boolean };
}

function fmt(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function projectStatusLabel(project: Project) {
  if (project.status === 'not_started' && ((project.openCount ?? 0) > 0 || (project.doneCount ?? 0) > 0)) return '进行中';
  return STATUS_LABELS[project.status] || project.status;
}

export function ProjectDetailPage() {
  const { uid } = useParams<{ uid: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshKey, toast, reloadPinned, bumpRefresh } = useApp();
  const tab = params.get('tab') || 'overview';

  const detailRes = useApi<ProjectDetail>(uid ? `/projects/${uid}` : null, undefined, [uid, refreshKey]);
  const notesRes = useApi<{ items: Note[] }>('/notes', { projectUid: uid, limit: 200 }, [uid, refreshKey]);
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);
  const draftsRes = useApi<{ items: any[] }>('/ai/drafts', { projectUid: uid }, [uid, refreshKey]);
  const templatesRes = useApi<{ notes: { key: string; title: string }[] }>('/note-templates', undefined, []);

  const [editOpen, setEditOpen] = React.useState(false);
  const [noteOpen, setNoteOpen] = React.useState(false);
  const [noteDefaultType, setNoteDefaultType] = React.useState('note');
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [draftUid, setDraftUid] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const project = detailRes.data?.project;

  const setTab = (key: string) => {
    const next = new URLSearchParams(params);
    next.set('tab', key);
    setParams(next, { replace: true });
  };

  const openNote = (type = 'note') => {
    setNoteDefaultType(type);
    setNoteOpen(true);
  };

  const togglePin = async () => {
    if (!project) return;
    try {
      await api.post(`/projects/${project.uid}/pin`, { pinned: !project.pinned });
      await reloadPinned();
      bumpRefresh();
      toast({ title: project.pinned ? '已取消固定' : '已固定到侧栏', tone: 'success' });
    } catch (err: any) {
      toast({ title: '操作失败', description: err?.message, tone: 'error' });
    }
  };

  const setArchived = async (archived: boolean) => {
    if (!project) return;
    try {
      await api.post(`/projects/${project.uid}/${archived ? 'unarchive' : 'archive'}`, {
        keepRecurring: true,
      });
      bumpRefresh();
      toast({ title: archived ? '已恢复到进行中' : '已归档', description: project.name, tone: 'success' });
    } catch (err: any) {
      toast({ title: '操作失败', description: err?.message, tone: 'error' });
    }
  };

  const copyInstruction = async () => {
    if (!uid) return;
    try {
      const res = await api.get<{ instruction?: string; text?: string } | string>(`/projects/${uid}/instruction`);
      const text = typeof res === 'string' ? res : res.instruction || res.text || JSON.stringify(res, null, 2);
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err: any) {
      toast({ title: '读取 AI 指令失败', description: err?.message, tone: 'error' });
    }
  };

  if (detailRes.loading && !project) {
    return (
      <div className="space-y-3 py-4">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (detailRes.error && !project) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center">
        <p className="text-sm text-muted-foreground">{detailRes.error.message}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate('/projects')}>
          回到项目列表
        </Button>
      </div>
    );
  }
  if (!project || !detailRes.data) return null;

  const { openTasks, activity, wip } = detailRes.data;
  const progress = project.progress ?? 0;
  const notes = notesRes.data?.items ?? [];
  const drafts = draftsRes.data?.items ?? [];
  const reviewNotes = notes.filter((n) => n.noteType === 'review');
  const outputNotes = notes.filter((n) => n.noteType === 'output');
  const assetNotes = notes.filter((n) => n.noteType === 'asset');
  const contentNotes = notes.filter((n) => !['review', 'output', 'asset'].includes(n.noteType));

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 py-2">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/projects" className="text-xs text-muted-foreground hover:text-foreground">
            项目
          </Link>
          <span className="text-xs text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">{project.name}</h1>
          <Badge variant="secondary">{project.type === 'ongoing' ? '长期业务' : '一次性交付'}</Badge>
          <Badge variant="outline">{projectStatusLabel(project)}</Badge>
          {project.archivedAt ? <Badge variant="destructive">已归档</Badge> : null}
          <Select
            value={project.uid}
            onValueChange={(next) => {
              if (next !== project.uid) navigate(`/project/${next}${tab !== 'overview' ? `?tab=${tab}` : ''}`);
            }}
          >
            <SelectTrigger className="h-8 w-auto min-w-28 gap-1.5 px-2.5 text-xs" aria-label="切换项目">
              <ChevronsUpDown className="size-3.5 text-muted-foreground" />
              <span>切换项目</span>
            </SelectTrigger>
            <SelectContent align="start">
              {(projectsRes.data?.items ?? [])
                .filter((item) => !item.archivedAt || item.uid === project.uid)
                .map((item) => (
                  <SelectItem key={item.uid} value={item.uid}>
                    {item.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={togglePin}>
              {project.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
              {project.pinned ? '取消固定' : '固定到侧栏'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" /> 编辑
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setArchived(Boolean(project.archivedAt))}>
              {project.archivedAt ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
              {project.archivedAt ? '恢复' : '归档'}
            </Button>
          </div>
        </div>

        <nav className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-0.5 sm:flex sm:flex-wrap">
          {TABS.map((item) => (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`shrink-0 rounded-md px-3 py-1.5 text-center text-sm ${
                tab === item.key ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {item.label}
              {item.key === 'reviews' && drafts.length ? (
                <span className="ml-1 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{drafts.length}</span>
              ) : null}
            </button>
          ))}
        </nav>
      </header>

      {tab === 'overview' ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-4">
            {wip.overLimit ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                进行中 {wip.count} 项，超过自设上限 {wip.limit} 项。先收口再开新活。
              </div>
            ) : null}

            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-1.5 text-sm font-medium">简介</h2>
              {project.description ? (
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{project.description}</p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  还没有简介。
                  <button className="ml-1 underline underline-offset-2" onClick={() => setEditOpen(true)}>
                    写一句
                  </button>
                </p>
              )}
              <Separator className="my-3" />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
                <span>进度 {progress}%</span>
                <span>待办 {project.openCount ?? 0}</span>
                <span>待验收 {project.reviewCount ?? 0}</span>
                <span>已完成 {project.doneCount ?? 0}</span>
                {project.overdueCount ? <span className="text-destructive">逾期 {project.overdueCount}</span> : null}
                <span>版本 {project.revision}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
              </div>
            </section>

            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Target className="size-4 text-muted-foreground" /> 下一步
              </h2>
              {project.nextStep ? (
                project.nextStep.uid ? (
                  <Link to={`/task/${project.nextStep.uid}`} className="inline-flex items-center gap-1 text-sm hover:underline">
                    {project.nextStep.name} <ArrowRight className="size-3.5" />
                  </Link>
                ) : (
                  <p className="text-sm">{project.nextStep.name}</p>
                )
              ) : (
                <p className="text-sm text-muted-foreground">还没有指定下一步。挑一条待办设为下一步，或者直接在概览里写。</p>
              )}
            </section>

            {project.riskNote ? (
              <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-950/40">
                <h2 className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="size-4" /> 风险与待确认事项
                </h2>
                <p className="whitespace-pre-wrap text-sm text-amber-900/90 dark:text-amber-100/90">{project.riskNote}</p>
              </section>
            ) : null}

            <section className="rounded-xl border bg-card p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-medium">待办（{openTasks.length}）</h2>
                <Button size="sm" variant="ghost" onClick={() => setTab('tasks')}>
                  看全部 <ArrowRight className="size-3.5" />
                </Button>
              </div>
              <div className="divide-y divide-border/60">
                {openTasks.slice(0, 6).map((task) => (
                  <TaskRow key={task.uid} task={task} onChanged={bumpRefresh} dense />
                ))}
                {!openTasks.length ? <p className="py-3 text-sm text-muted-foreground">还没有待办。</p> : null}
              </div>
            </section>

            <section className="rounded-xl border bg-card p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-medium">内容（{contentNotes.length}）</h2>
                <Button size="sm" variant="ghost" onClick={() => setTab('docs')}>
                  去整理 <ArrowRight className="size-3.5" />
                </Button>
              </div>
              <ul className="space-y-1.5">
                {contentNotes.slice(0, 5).map((note) => (
                  <li key={note.uid}>
                    <Link to={`/note/${note.uid}`} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent/40">
                      <FileText className="size-4 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{note.title}</span>
                      <Badge variant="outline" className="h-4 px-1 text-[10px]">
                        {NOTE_TYPE_LABELS[note.noteType] || note.noteType}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground">v{note.currentRevision}</span>
                    </Link>
                  </li>
                ))}
                {!contentNotes.length ? <li className="py-2 text-sm text-muted-foreground">还没有内容。</li> : null}
              </ul>
            </section>
          </div>

          <aside className="space-y-4">
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 text-sm font-medium">项目资产摘要</h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <Link to={`/project/${project.uid}?tab=outputs`} className="rounded-lg bg-muted/50 px-2 py-2 hover:bg-accent">
                  <p className="text-lg font-semibold tabular-nums">{outputNotes.length}</p>
                  <p className="text-[10px] text-muted-foreground">产出</p>
                </Link>
                <Link to={`/project/${project.uid}?tab=assets`} className="rounded-lg bg-muted/50 px-2 py-2 hover:bg-accent">
                  <p className="text-lg font-semibold tabular-nums">{assetNotes.length}</p>
                  <p className="text-[10px] text-muted-foreground">资产</p>
                </Link>
                <Link to={`/project/${project.uid}?tab=reviews`} className="rounded-lg bg-muted/50 px-2 py-2 hover:bg-accent">
                  <p className="text-lg font-semibold tabular-nums">{reviewNotes.length}</p>
                  <p className="text-[10px] text-muted-foreground">总结</p>
                </Link>
              </div>
            </section>

            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <History className="size-4 text-muted-foreground" /> 动态
              </h2>
              <ul className="space-y-1.5 text-xs">
                {activity.map((item) => (
                  <li key={item.seq} className="flex items-start gap-2">
                    <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary/60" />
                    <span className="min-w-0 flex-1 text-muted-foreground">
                      <span className="text-foreground">{ENTITY_LABELS[item.entityType] || item.entityType}</span>{' '}
                      {OP_LABELS[item.op] || item.op}
                      {item.actor && item.actor !== 'user' ? ` · ${item.actor}` : ''}
                      <span className="block text-[10px]">{fmt(item.createdAt)}</span>
                    </span>
                  </li>
                ))}
                {!activity.length ? <li className="text-muted-foreground">暂无记录。</li> : null}
              </ul>
            </section>

            <section className="rounded-xl border bg-card p-4 text-xs text-muted-foreground">
              <p>创建：{fmt(project.createdAt)}</p>
              <p>更新：{fmt(project.updatedAt)}</p>
              {project.nextReviewAt ? <p>下次复盘：{project.nextReviewAt.slice(0, 10)}</p> : null}
            </section>
          </aside>
        </div>
      ) : null}

      {tab === 'tasks' ? <ProjectTasks project={project} onChanged={bumpRefresh} /> : null}

      {tab === 'docs' ? (
        <ProjectNoteBoard
          title="内容"
          hint="项目背景、功能、流程和决定都放这里；每次改动都留修订历史。"
          notes={contentNotes}
          empty="还没有内容。先写项目说明、功能规格或运营流程。"
          onNew={() => openNote('note')}
          newLabel="新建内容"
        />
      ) : null}

      {tab === 'outputs' ? (
        <ProjectNoteBoard
          title="产出"
          hint="可交付的稿件、代码、设计、链接和发布记录。每条产出都可以继续补版本。"
          notes={outputNotes}
          empty="还没有产出。把已经交付或准备交付的东西记在这里。"
          onNew={() => openNote('output')}
          newLabel="新建产出"
        />
      ) : null}

      {tab === 'assets' ? (
        <ProjectNoteBoard
          title="资产"
          hint="账号、素材、合同、域名、模板等可复用资产，集中在一个项目里。"
          notes={assetNotes}
          empty="还没有资产。把常用素材、账号和文件位置记下来。"
          onNew={() => openNote('asset')}
          newLabel="新建资产"
        />
      ) : null}

      {tab === 'settings' ? (
        <section className="space-y-4">
          <div className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">项目配置</h2>
                <p className="mt-1 text-xs text-muted-foreground">名称、类型、状态、并行上限和风险口径。</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil className="size-4" /> 编辑配置
              </Button>
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <ConfigRow label="项目名称" value={project.name} />
              <ConfigRow label="项目类型" value={project.type === 'ongoing' ? '长期业务' : '一次性交付'} />
              <ConfigRow label="当前状态" value={projectStatusLabel(project)} />
              <ConfigRow label="并行上限（WIP）" value={project.wipLimit ? `${project.wipLimit} 项` : '不限'} />
              <ConfigRow label="下一步说明" value={project.nextStepText || '未填写'} />
              <ConfigRow label="当前版本" value={`v${project.revision}`} />
              <ConfigRow label="创建时间" value={fmt(project.createdAt)} />
              <ConfigRow label="最近更新" value={fmt(project.updatedAt)} />
            </dl>
            {project.riskNote ? (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-medium">风险与待确认</p>
                <p className="mt-1 whitespace-pre-wrap">{project.riskNote}</p>
              </div>
            ) : null}
          </div>
          <div className="rounded-2xl border bg-card p-4">
            <h2 className="text-sm font-semibold">AI 与数据</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              项目内容、产出、资产都会进入同一个同步接口。需要让 AI 整理时，复制项目指令交给外部模型，再把 JSON 草稿贴回来审阅。
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={copyInstruction}>
                <ClipboardCopy className="size-4" /> {copied ? '已复制 AI 指令' : '复制 AI 指令'}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setPasteOpen(true)}>
                <Upload className="size-4" /> 粘贴草稿 JSON
              </Button>
              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setArchived(Boolean(project.archivedAt))}>
                {project.archivedAt ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                {project.archivedAt ? '恢复项目' : '归档项目'}
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {tab === 'reviews' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
            <Sparkles className="size-4 text-primary" />
            <p className="text-sm">把仓库、笔记和素材交给 AI 整理，生成可逐条采纳的草稿。</p>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={copyInstruction}>
                {copied ? <ClipboardCopy className="size-4" /> : <ClipboardCopy className="size-4" />}
                {copied ? '已复制' : '复制 AI 指令'}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setPasteOpen(true)}>
                <Upload className="size-4" /> 粘贴草稿 JSON
              </Button>
              <Button size="sm" onClick={() => openNote('review')}>
                <Plus className="size-4" /> 写复盘
              </Button>
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-sm font-medium">AI 整理草稿（{drafts.length}）</h2>
            {drafts.length ? (
              <ul className="space-y-2">
                {drafts.map((draft) => (
                  <li key={draft.uid}>
                    <button
                      type="button"
                      onClick={() => setDraftUid(draft.uid)}
                      className="flex w-full items-start gap-3 rounded-xl border bg-card p-3 text-left hover:border-primary/40 hover:shadow-sm"
                    >
                      <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium">{draft.title || '未命名草稿'}</span>
                          <Badge variant="outline" className="h-4 px-1 text-[10px]">
                            {draft.kind}
                          </Badge>
                          <Badge
                            variant={draft.status === 'applied' ? 'secondary' : 'default'}
                            className="h-4 px-1 text-[10px]"
                          >
                            {draft.status === 'applied' ? '已应用' : '待审阅'}
                          </Badge>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {draft.proposals?.length ?? 0} 条建议 · 基于版本 {draft.baseRevision ?? '—'} · {fmt(draft.createdAt)}
                        </p>
                      </div>
                      <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                还没有草稿。复制上面的指令交给你的 AI，把返回的 JSON 粘贴回来即可。
              </div>
            )}
          </div>

          <div>
            <h2 className="mb-2 text-sm font-medium">复盘记录（{reviewNotes.length}）</h2>
            {reviewNotes.length ? (
              <ul className="space-y-2">
                {reviewNotes.map((note) => (
                  <li key={note.uid}>
                    <Link to={`/note/${note.uid}`} className="flex items-center gap-2 rounded-xl border bg-card p-3 text-sm hover:border-primary/40">
                      <Lightbulb className="size-4 text-amber-500" />
                      <span className="min-w-0 flex-1 truncate">{note.title}</span>
                      <span className="text-[11px] text-muted-foreground">{fmt(note.updatedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">还没有复盘记录。用「写复盘」从模板开始，按周或按版本收口。</p>
            )}
          </div>
        </section>
      ) : null}

      <ProjectEditDialog
        open={editOpen}
        project={project}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          bumpRefresh();
          detailRes.reload();
        }}
      />

      <CreateNoteDialog
        open={noteOpen}
        projectUid={project.uid}
        templates={templatesRes.data?.notes ?? []}
        defaultType={noteDefaultType}
        onClose={() => setNoteOpen(false)}
        onCreated={(noteUid) => {
          bumpRefresh();
          notesRes.reload();
          if (noteUid) navigate(`/note/${noteUid}`);
        }}
      />

      <PasteDraftDialog
        open={pasteOpen}
        project={project}
        onClose={() => setPasteOpen(false)}
        onCreated={(uid) => {
          draftsRes.reload();
          setDraftUid(uid);
        }}
      />

      <DraftReviewDialog
        draftUid={draftUid}
        onClose={() => setDraftUid(null)}
        onApplied={() => {
          bumpRefresh();
          draftsRes.reload();
          notesRes.reload();
          detailRes.reload();
        }}
      />
    </div>
  );
}

function ProjectNoteBoard({
  title,
  hint,
  notes,
  empty,
  onNew,
  newLabel,
}: {
  title: string;
  hint: string;
  notes: Note[];
  empty: string;
  onNew: () => void;
  newLabel: string;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{title}（{notes.length}）</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
        </div>
        <Button size="sm" onClick={onNew}>
          <Plus className="size-4" /> {newLabel}
        </Button>
      </div>
      {notes.length ? (
        <ul className="grid gap-2 md:grid-cols-2">
          {notes.map((note) => (
            <li key={note.uid} className="min-w-0">
              <Link
                to={`/note/${note.uid}`}
                className="flex h-full min-w-0 flex-col rounded-xl border bg-card p-3 transition-colors hover:border-primary/40 hover:shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <Badge variant="outline" className="h-4 px-1 text-[10px]">
                    {NOTE_TYPE_LABELS[note.noteType] || note.noteType}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground">v{note.currentRevision}</span>
                </div>
                <span className="mt-2 line-clamp-1 text-sm font-medium">{note.title}</span>
                <p className="mt-1 line-clamp-2 flex-1 text-xs leading-5 text-muted-foreground">
                  {note.bodyMarkdown.replace(/[#*>`|-]/g, '').slice(0, 160) || '（空白）'}
                </p>
                <span className="mt-2 text-[10px] text-muted-foreground">{fmt(note.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed bg-card/60 p-8 text-center text-sm text-muted-foreground">{empty}</div>
      )}
    </section>
  );
}

function ConfigRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2">
      <dt className="text-[10px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium">{value}</dd>
    </div>
  );
}

function ProjectEditDialog({
  open,
  project,
  onClose,
  onSaved,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useApp();
  const [name, setName] = React.useState(project.name);
  const [description, setDescription] = React.useState(project.description);
  const [type, setType] = React.useState(project.type);
  const [status, setStatus] = React.useState(project.status);
  const [wipLimit, setWipLimit] = React.useState(project.wipLimit ? String(project.wipLimit) : '');
  const [nextStepText, setNextStepText] = React.useState(project.nextStepText || '');
  const [riskNote, setRiskNote] = React.useState(project.riskNote || '');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setName(project.name);
    setDescription(project.description);
    setType(project.type);
    setStatus(project.status);
    setWipLimit(project.wipLimit ? String(project.wipLimit) : '');
    setNextStepText(project.nextStepText || '');
    setRiskNote(project.riskNote || '');
  }, [open, project]);

  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/projects/${project.uid}`, {
        baseRevision: project.revision,
        name,
        description,
        type,
        status,
        wipLimit: wipLimit ? Number(wipLimit) : null,
        nextStepText: nextStepText || null,
        riskNote: riskNote.trim() || null,
      });
      toast({ title: '项目已更新', tone: 'success' });
      onSaved();
      onClose();
    } catch (err: any) {
      toast({ title: '保存失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => (!value ? onClose() : null)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>编辑项目</DialogTitle>
          <DialogDescription>简介、类型和状态会直接决定项目页与今天页的展示。</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="project-name">名称</Label>
            <Input id="project-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="project-desc">简介</Label>
            <Textarea id="project-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>类型</Label>
              <Select value={type} onValueChange={(v) => setType(v as any)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="delivery">一次性交付</SelectItem>
                  <SelectItem value="ongoing">长期业务</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>状态</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(STATUS_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="project-risk">风险与待确认事项</Label>
            <Textarea
              id="project-risk"
              rows={3}
              value={riskNote}
              onChange={(e) => setRiskNote(e.target.value)}
              placeholder="客户还没拍板的口径、依赖的外部资源、需要确认的费用……在概览里会一直亮着。"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="project-wip">并行上限（WIP）</Label>
              <Input
                id="project-wip"
                type="number"
                min={1}
                value={wipLimit}
                onChange={(e) => setWipLimit(e.target.value)}
                placeholder="不限"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="project-next">下一步（无待办时展示）</Label>
              <Input id="project-next" value={nextStepText} onChange={(e) => setNextStepText(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button onClick={save} disabled={busy || !name.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} 保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateNoteDialog({
  open,
  projectUid,
  templates,
  defaultType = 'note',
  onClose,
  onCreated,
}: {
  open: boolean;
  projectUid: string;
  templates: { key: string; title: string }[];
  defaultType?: string;
  onClose: () => void;
  onCreated: (noteUid: string | null) => void;
}) {
  const { user, toast } = useApp();
  const [title, setTitle] = React.useState('');
  const [templateKey, setTemplateKey] = React.useState('blank');
  const [noteType, setNoteType] = React.useState('note');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setTitle('');
      setTemplateKey('blank');
      setNoteType(defaultType);
    }
  }, [open, defaultType]);

  const create = async () => {
    if (!user) return;
    setBusy(true);
    const uid = newClientUid('n');
    try {
      const res = await mutate(user.id, {
        type: 'note.create',
        entityType: 'note',
        entityUid: uid,
        payload: {
          uid,
          projectUid,
          title: title.trim() || undefined,
          noteType,
          templateKey: templateKey === 'blank' ? undefined : templateKey,
        },
      });
      const createdUid = res.response?.uid ?? uid;
      toast({ title: res.queued ? '已保存，等待同步' : '内容已创建', tone: 'success' });
      onCreated(createdUid);
      onClose();
    } catch (err: any) {
      toast({ title: '创建失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => (!value ? onClose() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>新建{noteType === 'output' ? '产出' : noteType === 'asset' ? '资产' : '内容'}</DialogTitle>
          <DialogDescription>模板只是起点，正文可以随时改。</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="note-template">模板</Label>
            <Select value={templateKey} onValueChange={setTemplateKey}>
              <SelectTrigger id="note-template">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="blank">空白{noteType === 'output' ? '产出' : noteType === 'asset' ? '资产' : '内容'}</SelectItem>
                {templates.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>类型</Label>
            <Select value={noteType} onValueChange={setNoteType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(NOTE_TYPE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="note-title">标题（可选）</Label>
            <Input id="note-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="留空则用模板标题" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button onClick={create} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} 创建
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SAMPLE_DRAFT = `{
  "schemaVersion": 1,
  "kind": "project_update",
  "projectUid": "",
  "baseRevision": 0,
  "title": "整理草稿",
  "sourceRefs": [
    { "key": "s1", "type": "note", "targetUid": "…", "label": "项目说明" }
  ],
  "proposals": [
    {
      "key": "p1",
      "action": "add_task",
      "title": "补一条待办",
      "sourceKeys": ["s1"],
      "evidenceStatus": "confirmed"
    }
  ]
}`;

function PasteDraftDialog({
  open,
  project,
  onClose,
  onCreated,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
  onCreated: (uid: string) => void;
}) {
  const { toast } = useApp();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) setText('');
  }, [open]);

  const submit = async () => {
    setBusy(true);
    try {
      const parsed = JSON.parse(text);
      const body = {
        ...parsed,
        projectUid: parsed.projectUid || project.uid,
        baseRevision: parsed.baseRevision ?? project.revision,
      };
      const res = await api.post<{ draft: { uid: string }; deduped?: boolean }>('/ai/drafts', body);
      toast({
        title: res.deduped ? '已存在同一份草稿，直接打开' : '草稿已保存',
        description: res.deduped ? '内容与来源完全相同，未重复入库' : '现在可以逐条预览并采纳',
        tone: 'success',
      });
      onCreated(res.draft.uid);
      onClose();
    } catch (err: any) {
      toast({ title: '草稿无效', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => (!value ? onClose() : null)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>粘贴 AI 草稿 JSON</DialogTitle>
          <DialogDescription>
            合同版本 schemaVersion=1；同一份草稿重复提交只入库一次。项目固定为「{project.name}」。
          </DialogDescription>
        </DialogHeader>
        <Textarea
          rows={14}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={SAMPLE_DRAFT}
          className="font-mono text-xs"
        />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button onClick={submit} disabled={busy || !text.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} 保存草稿
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
