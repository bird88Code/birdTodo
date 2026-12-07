import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Clock3, Eye, FileText, History, Loader2, Pencil, RotateCcw, Save, Trash2 } from 'lucide-react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, Note, Project } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { useApi } from '@/lib/use-api';
import { mutate } from '@/lib/offline';

const NOTE_TYPES = [
  { value: 'overview', label: '简介' },
  { value: 'spec', label: '功能' },
  { value: 'workflow', label: '流程' },
  { value: 'review', label: '复盘' },
  { value: 'note', label: '笔记' },
  { value: 'output', label: '产出' },
  { value: 'asset', label: '资产' },
];

interface Revision {
  revision: number;
  title: string;
  bodyMarkdown: string;
  source: string;
  draftUid: string | null;
  createdAt: string;
}

function renderMarkdown(markdown: string) {
  const html = marked.parse(markdown || '', { async: false, gfm: true, breaks: true }) as string;
  return DOMPurify.sanitize(html);
}

export function NotePage() {
  const { uid } = useParams<{ uid: string }>();
  const navigate = useNavigate();
  const { user, toast, bumpRefresh, refreshKey } = useApp();
  const noteRes = useApi<Note>(uid ? `/notes/${uid}` : null, undefined, [uid, refreshKey]);
  const revisionsRes = useApi<{ currentRevision: number; items: Revision[] }>(
    uid ? `/notes/${uid}/revisions` : null,
    { limit: 30 },
    [uid, refreshKey]
  );
  const projectsRes = useApi<{ items: Project[] }>('/projects', { limit: 100 }, [refreshKey]);

  const note = noteRes.data;
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');
  const [noteType, setNoteType] = React.useState('note');
  const [groupName, setGroupName] = React.useState('');
  const [preview, setPreview] = React.useState(false);
  const [revision, setRevision] = React.useState<number | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [hydrated, setHydrated] = React.useState<string | null>(null);
  const [viewing, setViewing] = React.useState<Revision | null>(null);

  React.useEffect(() => {
    if (!note || hydrated === `${note.uid}:${note.revision}`) return;
    setTitle(note.title);
    setBody(note.bodyMarkdown || '');
    setNoteType(note.noteType);
    setGroupName(note.groupName || '');
    setRevision(note.revision);
    setDirty(false);
    setHydrated(`${note.uid}:${note.revision}`);
  }, [note, hydrated]);

  const save = React.useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!uid || !user || revision == null) return;
      setSaving(true);
      try {
        const res = await mutate(user.id, {
          type: 'note.update',
          entityType: 'note',
          entityUid: uid,
          baseRevision: revision,
          payload: {
            uid,
            baseRevision: revision,
            title: title.trim() || '未命名笔记',
            bodyMarkdown: body,
            noteType,
            groupName: groupName.trim() || null,
            // 静默保存 = 自动保存：服务端把短时间内的连续改动合并进同一条修订
            autosave: Boolean(options.silent),
          },
        });
        const updated = res.response;
        if (updated?.revision) setRevision(updated.revision);
        setDirty(false);
        if (!options.silent) {
          toast({ title: res.queued ? '已保存（待同步）' : '已保存', tone: 'success' });
        }
        bumpRefresh();
        revisionsRes.reload();
      } catch (err: any) {
        toast({ title: '保存失败', description: err?.message, tone: 'error' });
      } finally {
        setSaving(false);
      }
    },
    [uid, user, revision, title, body, noteType, groupName, toast, bumpRefresh, revisionsRes]
  );

  // 停顿 1.5 秒自动保存草稿，避免边写边丢
  React.useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => void save({ silent: true }), 1500);
    return () => clearTimeout(timer);
  }, [dirty, title, body, noteType, groupName, save]);

  const restore = async (target: Revision) => {
    if (!uid) return;
    try {
      const res = await api.post<Note>(`/notes/${uid}/restore-revision`, { revision: target.revision });
      setTitle(res.title);
      setBody(res.bodyMarkdown);
      setRevision(res.revision);
      setViewing(null);
      setDirty(false);
      bumpRefresh();
      revisionsRes.reload();
      noteRes.reload();
      toast({ title: `已恢复第 ${target.revision} 版`, description: '恢复动作本身也会记一条修订', tone: 'success' });
    } catch (err: any) {
      toast({ title: '恢复失败', description: err?.message, tone: 'error' });
    }
  };

  const remove = async () => {
    if (!uid) return;
    try {
      await api.del(`/notes/${uid}`);
      toast({ title: '笔记已删除', tone: 'success' });
      bumpRefresh();
      navigate(-1);
    } catch (err: any) {
      toast({ title: '删除失败', description: err?.message, tone: 'error' });
    }
  };

  if (noteRes.loading && !note) {
    return (
      <div className="mx-auto max-w-4xl space-y-3 py-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (noteRes.error && !note) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center">
        <p className="text-sm text-muted-foreground">{noteRes.error.message}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate(-1)}>
          返回
        </Button>
      </div>
    );
  }
  if (!note) return null;

  const project = projectsRes.data?.items.find((p) => p.uid === note.projectUid);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft className="size-4" /> 返回
        </Button>
        {project ? (
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/project/${project.uid}?tab=docs`}>
              <FileText className="size-4" /> {project.name}
            </Link>
          </Button>
        ) : (
          <Badge variant="secondary">未归属项目</Badge>
        )}
        <Badge variant="outline">v{note.currentRevision}</Badge>
        <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {saving ? (
            <>
              <Loader2 className="size-3.5 animate-spin" /> 保存中
            </>
          ) : dirty ? (
            '未保存'
          ) : (
            <>
              <Clock3 className="size-3.5" /> 已保存 {note.updatedAt ? new Date(note.updatedAt).toLocaleTimeString() : ''}
            </>
          )}
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
              className="min-w-0 flex-1 border-none px-0 text-lg font-semibold shadow-none focus-visible:ring-0"
              placeholder="笔记标题"
            />
            <Select
              value={noteType}
              onValueChange={(v) => {
                setNoteType(v);
                setDirty(true);
              }}
            >
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NOTE_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={() => setPreview((v) => !v)}>
              {preview ? <Pencil className="size-4" /> : <Eye className="size-4" />}
              {preview ? '编辑' : '预览'}
            </Button>
            <Button size="sm" onClick={() => save()} disabled={saving}>
              <Save className="size-4" /> 保存
            </Button>
          </div>

          {preview ? (
            <div
              className="min-h-[320px] rounded-xl border bg-card p-5 text-sm leading-6 [&_blockquote]:bg-muted/40 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_h1]:mb-2 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:font-medium [&_li]:ml-5 [&_li]:list-disc [&_p]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:bg-muted [&_th]:px-2 [&_th]:py-1"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(body) }}
            />
          ) : (
            <Textarea
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setDirty(true);
              }}
              rows={22}
              className="resize-y font-mono text-[13px] leading-6"
              placeholder="支持 Markdown：用 ## 分节，用 - 列点。"
            />
          )}

          <p className="text-[11px] text-muted-foreground">
            正文每次保存都会新增一条修订；恢复旧版本不会删除历史。
          </p>
        </div>

        <aside className="space-y-3">
          <div className="space-y-1.5 rounded-xl border bg-card p-3">
            <Label htmlFor="note-group">分组</Label>
            <Input
              id="note-group"
              value={groupName}
              onChange={(e) => {
                setGroupName(e.target.value);
                setDirty(true);
              }}
              placeholder="例如：功能 / 流程"
            />
            <p className="text-[11px] text-muted-foreground">分组只影响项目资料里的排序与归类。</p>
          </div>

          <div className="rounded-xl border bg-card p-3">
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
              <History className="size-4 text-muted-foreground" /> 修订历史
            </h2>
            <ScrollArea className="max-h-[340px]">
              <ul className="space-y-1">
                {(revisionsRes.data?.items ?? []).map((item) => (
                  <li key={item.revision}>
                    <button
                      type="button"
                      onClick={() => setViewing(item)}
                      className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-accent/50"
                    >
                      <span className="w-8 shrink-0 text-muted-foreground">v{item.revision}</span>
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {item.source === 'ai_draft' ? 'AI' : item.source === 'restore' ? '恢复' : '手改'}
                      </span>
                    </button>
                  </li>
                ))}
                {!revisionsRes.data?.items?.length ? (
                  <li className="px-1 py-2 text-xs text-muted-foreground">还没有修订记录。</li>
                ) : null}
              </ul>
            </ScrollArea>
          </div>

          <div className="rounded-xl border bg-card p-3">
            <p className="text-[11px] text-muted-foreground">
              创建 {note.createdAt ? new Date(note.createdAt).toLocaleString() : '—'}
            </p>
            <p className="text-[11px] text-muted-foreground">
              更新 {note.updatedAt ? new Date(note.updatedAt).toLocaleString() : '—'}
            </p>
            <Separator className="my-2" />
            <Button size="sm" variant="ghost" className="w-full text-destructive" onClick={remove}>
              <Trash2 className="size-4" /> 删除笔记
            </Button>
          </div>
        </aside>
      </div>

      <Dialog open={Boolean(viewing)} onOpenChange={(open) => (!open ? setViewing(null) : null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              第 {viewing?.revision} 版 · {viewing?.title}
            </DialogTitle>
            <DialogDescription>
              {viewing ? new Date(viewing.createdAt).toLocaleString() : ''} ·{' '}
              {viewing?.source === 'ai_draft' ? '由 AI 草稿写入' : viewing?.source === 'restore' ? '恢复产生' : '手动编辑'}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[50vh] rounded-lg border bg-muted/30 p-3">
            <pre className="whitespace-pre-wrap text-xs leading-5">{viewing?.bodyMarkdown}</pre>
          </ScrollArea>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setViewing(null)}>
              关闭
            </Button>
            <Button onClick={() => viewing && restore(viewing)}>
              <RotateCcw className="size-4" /> 恢复这一版
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
