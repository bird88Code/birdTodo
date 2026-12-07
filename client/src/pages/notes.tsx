import * as React from 'react';
import { Link } from 'react-router-dom';
import { FileText, NotebookPen, Plus, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/use-api';
import { Note, Project } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { useGlobalAdd } from '@/components/Shell/global-add';
import { useDebounced } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const NOTE_TYPES = [
  { key: 'all', label: '全部' },
  { key: 'note', label: '资料' },
  { key: 'spec', label: '功能' },
  { key: 'workflow', label: '流程' },
  { key: 'review', label: '复盘' },
  { key: 'output', label: '产出' },
  { key: 'asset', label: '资产' },
];

const NOTE_TYPE_LABELS: Record<string, string> = {
  overview: '项目简介',
  spec: '功能规格',
  workflow: '流程',
  review: '复盘',
  output: '产出',
  asset: '资产',
  note: '资料',
};

const NOTE_TONES = [
  'border-[#d6e2f8] bg-[#f7faff]',
  'border-[#e3d9f4] bg-[#fbf8ff]',
  'border-[#f0e0b4] bg-[#fffcf3]',
  'border-[#cfe4d8] bg-[#f8fdf9]',
];

export function NotesPage() {
  const { refreshKey } = useApp();
  const { openAdd } = useGlobalAdd();
  const [type, setType] = React.useState('all');
  const [q, setQ] = React.useState('');
  const debouncedQ = useDebounced(q.trim(), 300);

  const notesRes = useApi<{ items: Note[] }>(
    '/notes',
    { limit: 200, noteType: type === 'all' ? undefined : type, q: debouncedQ || undefined },
    [type, debouncedQ, refreshKey]
  );
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);

  const notes = notesRes.data?.items ?? [];
  const projectMap = new Map((projectsRes.data?.items ?? []).map((project) => [project.uid, project.name]));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 py-2">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-[-0.03em]">
            <NotebookPen className="size-6 text-[#2047bd]" /> 笔记
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{notes.length} 篇 · 项目资料、复盘、产出和资产都在这里</p>
        </div>
        <Button className="bg-[#2047bd] hover:bg-[#183eb3]" onClick={() => openAdd('note')}>
          <Plus className="size-4" /> 新建笔记
        </Button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-4 gap-1 rounded-xl bg-muted p-0.5 sm:flex sm:flex-wrap">
          {NOTE_TYPES.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setType(item.key)}
              className={cn(
                'shrink-0 rounded-lg px-3 py-1.5 text-center text-xs transition-colors',
                type === item.key ? 'bg-background font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜索标题或正文"
            className="h-9 bg-card pl-8"
            aria-label="搜索笔记"
          />
        </div>
      </div>

      {notesRes.loading && !notesRes.data ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : notes.length ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {notes.map((note, index) => (
            <Link
              key={note.uid}
              to={`/note/${note.uid}`}
              className={cn(
                'group flex min-h-40 flex-col rounded-2xl border p-4 transition-all hover:-translate-y-0.5 hover:border-[#2047bd]/40 hover:shadow-md',
                NOTE_TONES[index % NOTE_TONES.length]
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="rounded-full bg-white/70 px-2 py-1 text-[10px] font-medium text-muted-foreground">
                  {NOTE_TYPE_LABELS[note.noteType] || note.noteType}
                </span>
                <span className="shrink-0 text-[10px] text-muted-foreground">{formatDate(note.updatedAt)}</span>
              </div>
              <h2 className="mt-2 line-clamp-2 text-base font-semibold leading-6 group-hover:text-[#15399e]">{note.title}</h2>
              <p className="mt-1 line-clamp-3 flex-1 text-xs leading-5 text-muted-foreground">
                {plainText(note.bodyMarkdown) || '还没有正文，打开后可以继续写。'}
              </p>
              <div className="mt-3 flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
                <FileText className="size-3.5 shrink-0" />
                <span className="truncate">
                  {note.projectUid ? projectMap.get(note.projectUid) || '项目资料' : '个人笔记'}
                </span>
                <span className="ml-auto shrink-0">v{note.currentRevision}</span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed bg-card/60 p-10 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[#e8edff] text-[#15399e]">
            <NotebookPen className="size-6" />
          </span>
          <p className="mt-3 text-sm font-semibold">{debouncedQ ? '没有匹配的笔记' : '还没有笔记'}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {debouncedQ ? '换个关键词，或清空搜索。' : '把项目背景、决定和复盘写下来，下一次打开就不用重新想。'}
          </p>
          {!debouncedQ ? (
            <Button size="sm" className="mt-4 bg-[#2047bd] hover:bg-[#183eb3]" onClick={() => openAdd('note')}>
              <Plus className="size-4" /> 新建笔记
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~\-\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

function formatDate(value?: string) {
  if (!value) return '刚刚';
  const date = new Date(value);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}
