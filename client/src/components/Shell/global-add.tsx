import * as React from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { api, Project } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { mutate, newClientUid } from '@/lib/offline';

export type AddTab = 'task' | 'idea' | 'event' | 'note';

interface GlobalAddContextValue {
  openAdd: (tab?: AddTab) => void;
  closeAdd: () => void;
  open: boolean;
}

const GlobalAddContext = React.createContext<GlobalAddContextValue | null>(null);

export function useGlobalAdd() {
  const ctx = React.useContext(GlobalAddContext);
  if (!ctx) throw new Error('useGlobalAdd 必须在 GlobalAdd 内使用');
  return ctx;
}

function defaultTabForPath(pathname: string): AddTab {
  if (pathname.startsWith('/notes')) return 'note';
  if (pathname.startsWith('/inbox')) return 'idea';
  if (pathname.startsWith('/calendar')) return 'event';
  return 'task';
}

export function GlobalAdd({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<AddTab>('task');
  const navigate = useNavigate();
  const { user, toast, bumpRefresh } = useApp();

  const openAdd = React.useCallback(
    (next?: AddTab) => {
      setTab(next ?? defaultTabForPath(window.location.pathname));
      setOpen(true);
    },
    []
  );
  const closeAdd = React.useCallback(() => setOpen(false), []);

  // 键盘可达：g 然后 n 不冲突，用 Ctrl/Cmd+K 打开新增
  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openAdd();
      }
      if (event.key === 'Escape' && open) setOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [openAdd, open]);

  const value = { openAdd, closeAdd, open };

  return (
    <GlobalAddContext.Provider value={value}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>快速新增</DialogTitle>
            <DialogDescription>只填一行也能存下；联网时立即写入，离线时进入待同步队列。</DialogDescription>
          </DialogHeader>
          <Tabs value={tab} onValueChange={(v) => setTab(v as AddTab)}>
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="task">待办</TabsTrigger>
              <TabsTrigger value="note">笔记</TabsTrigger>
              <TabsTrigger value="idea">灵感</TabsTrigger>
              <TabsTrigger value="event">日程</TabsTrigger>
            </TabsList>
            <TabsContent value="task" className="pt-3">
              <TaskTab
                onDone={(href) => {
                  setOpen(false);
                  bumpRefresh();
                  if (href) navigate(href);
                }}
              />
            </TabsContent>
            <TabsContent value="note" className="pt-3">
              <NoteTab
                onDone={(uid) => {
                  setOpen(false);
                  bumpRefresh();
                  toast({ title: '笔记已创建', tone: 'success' });
                  navigate(`/note/${uid}`);
                }}
              />
            </TabsContent>
            <TabsContent value="idea" className="pt-3">
              <IdeaTab
                onDone={() => {
                  setOpen(false);
                  bumpRefresh();
                  toast({ title: '已记下', tone: 'success' });
                  navigate('/inbox');
                }}
              />
            </TabsContent>
            <TabsContent value="event" className="pt-3">
              <EventTab
                onDone={() => {
                  setOpen(false);
                  bumpRefresh();
                  toast({ title: '日程已创建', tone: 'success' });
                  navigate('/calendar');
                }}
              />
            </TabsContent>
          </Tabs>
          {!user ? null : <p className="text-xs text-muted-foreground">快捷键 Ctrl/⌘ + K 打开此面板。</p>}
        </DialogContent>
      </Dialog>
    </GlobalAddContext.Provider>
  );
}

function useProjects() {
  const [projects, setProjects] = React.useState<Project[]>([]);
  React.useEffect(() => {
    api
      .get<{ items: Project[] }>('/projects')
      .then((res) => setProjects(res.items))
      .catch(() => setProjects([]));
  }, []);
  return projects;
}

function TaskTab({ onDone }: { onDone: (href?: string) => void }) {
  const { user, toast } = useApp();
  const projects = useProjects();
  const [name, setName] = React.useState('');
  const [projectUid, setProjectUid] = React.useState<string>('none');
  const [date, setDate] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !user) return;
    setBusy(true);
    const uid = newClientUid('t');
    try {
      const result = await mutate(user.id, {
        type: 'task.create',
        entityType: 'task',
        entityUid: uid,
        payload: {
          uid,
          name: name.trim(),
          projectUid: projectUid === 'none' ? null : projectUid,
          start: date || null,
        },
        optimistic: { kind: 'task', snapshot: { uid, name: name.trim(), startDate: date || null } },
      });
      setName('');
      if (result.queued) toast({ title: '已加入待同步队列', description: name, tone: 'default' });
      else toast({ title: '已创建待办', description: name, tone: 'success' });
      onDone(date ? '/today' : '/tasks');
    } catch (err: any) {
      toast({ title: '创建失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div className="space-y-1.5">
        <Label htmlFor="add-task-name">待办内容</Label>
        <Input id="add-task-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：买电池" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="add-task-project">项目</Label>
          <Select value={projectUid} onValueChange={setProjectUid}>
            <SelectTrigger id="add-task-project">
              <SelectValue placeholder="日常待办" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">日常待办（不选项目）</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.uid} value={p.uid}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="add-task-date">安排到</Label>
          <Input id="add-task-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? '保存中…' : '创建'}
        </Button>
      </div>
    </form>
  );
}

function NoteTab({ onDone }: { onDone: (uid: string) => void }) {
  const { user, toast } = useApp();
  const projects = useProjects();
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');
  const [noteType, setNoteType] = React.useState('note');
  const [projectUid, setProjectUid] = React.useState('none');
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !user) return;
    setBusy(true);
    const uid = newClientUid('n');
    try {
      const res = await mutate(user.id, {
        type: 'note.create',
        entityType: 'note',
        entityUid: uid,
        payload: {
          uid,
          title: title.trim(),
          bodyMarkdown: body,
          noteType,
          projectUid: projectUid === 'none' ? null : projectUid,
        },
      });
      const createdUid = res.response?.uid ?? uid;
      if (res.queued) toast({ title: '笔记已本地保存', description: '联网后自动补传', tone: 'default' });
      onDone(createdUid);
    } catch (err: any) {
      toast({ title: '创建失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div className="space-y-1.5">
        <Label htmlFor="add-note-title">标题</Label>
        <Input id="add-note-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：这个项目的三条关键判断" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>类型</Label>
          <Select value={noteType} onValueChange={setNoteType}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="note">资料</SelectItem>
              <SelectItem value="spec">功能规格</SelectItem>
              <SelectItem value="workflow">流程</SelectItem>
              <SelectItem value="review">复盘</SelectItem>
              <SelectItem value="output">产出</SelectItem>
              <SelectItem value="asset">资产</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>归属项目</Label>
          <Select value={projectUid} onValueChange={setProjectUid}>
            <SelectTrigger>
              <SelectValue placeholder="个人笔记" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">个人笔记</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.uid} value={p.uid}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="add-note-body">正文</Label>
        <Textarea
          id="add-note-body"
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="可以先写一段，之后在笔记页继续完善。"
        />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy || !title.trim()}>
          {busy ? '保存中…' : '创建笔记'}
        </Button>
      </div>
    </form>
  );
}

function IdeaTab({ onDone }: { onDone: () => void }) {
  const { user, toast } = useApp();
  const [content, setContent] = React.useState('');
  const [link, setLink] = React.useState('');
  const { closeAdd } = useGlobalAdd();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!content.trim() || !user) return;
    const uid = newClientUid('i');
    try {
      const result = await mutate(user.id, {
        type: 'inbox.create',
        entityType: 'inbox',
        entityUid: uid,
        payload: { uid, content: content.trim(), link: link.trim() || null },
        optimistic: { kind: 'inbox', snapshot: { uid, content: content.trim() } },
      });
      setContent('');
      setLink('');
      if (result.queued) toast({ title: '灵感已本地保存', description: '联网后自动补传', tone: 'default' });
      onDone();
    } catch (err: any) {
      toast({ title: '保存失败', description: err?.message, tone: 'error' });
    }
    void closeAdd;
  };

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div className="space-y-1.5">
        <Label htmlFor="add-idea">想到什么就写什么</Label>
        <Textarea
          id="add-idea"
          autoFocus
          rows={4}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="一句话也可以，之后再整理"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="add-idea-link">参考链接（可选）</Label>
        <Input id="add-idea-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={!content.trim()}>
          记下来
        </Button>
      </div>
    </form>
  );
}

function EventTab({ onDone }: { onDone: () => void }) {
  const { user, toast } = useApp();
  const projects = useProjects();
  const [title, setTitle] = React.useState('');
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = React.useState('10:00');
  const [endTime, setEndTime] = React.useState('11:00');
  const [allDay, setAllDay] = React.useState(false);
  const [projectUid, setProjectUid] = React.useState('none');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !user) return;
    const uid = newClientUid('e');
    try {
      const result = await mutate(user.id, {
        type: 'event.create',
        entityType: 'event',
        entityUid: uid,
        payload: {
          uid,
          title: title.trim(),
          allDay,
          start: allDay ? date : { date, time: startTime },
          end: allDay ? date : { date, time: endTime },
          projectUid: projectUid === 'none' ? null : projectUid,
        },
      });
      if (result.queued) toast({ title: '日程已保存，等待同步', tone: 'default' });
      onDone();
    } catch (err: any) {
      toast({ title: '创建日程失败', description: err?.message, tone: 'error' });
    }
  };

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div className="space-y-1.5">
        <Label htmlFor="add-event-title">日程标题</Label>
        <Input id="add-event-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：看场地" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="add-event-date">日期</Label>
          <Input id="add-event-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="add-event-start">开始</Label>
          <Input id="add-event-start" type="time" value={startTime} disabled={allDay} onChange={(e) => setStartTime(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="add-event-end">结束</Label>
          <Input id="add-event-end" type="time" value={endTime} disabled={allDay} onChange={(e) => setEndTime(e.target.value)} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="size-4 rounded border-input" />
        全天日程
      </label>
      <div className="space-y-1.5">
        <Label htmlFor="add-event-project">归属项目（可选）</Label>
        <Select value={projectUid} onValueChange={setProjectUid}>
          <SelectTrigger id="add-event-project">
            <SelectValue placeholder="不归属项目" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">不归属项目</SelectItem>
            {projects.map((p) => (
              <SelectItem key={p.uid} value={p.uid}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={!title.trim()}>
          创建日程
        </Button>
      </div>
    </form>
  );
}
