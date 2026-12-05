import * as React from 'react';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api, CalendarEvent, Project } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { mutate } from '@/lib/offline';

const REPEAT_OPTIONS = [
  { key: 'none', label: '不重复' },
  { key: 'daily', label: '每天' },
  { key: 'weekdays', label: '工作日' },
  { key: 'weekly', label: '每周' },
  { key: 'monthly', label: '每月' },
  { key: 'yearly', label: '每年' },
];

const REMINDERS = [
  { key: 'none', label: '不提醒' },
  { key: 'on_time', label: '当时' },
  { key: '10m', label: '提前 10 分钟' },
  { key: '1h', label: '提前 1 小时' },
  { key: '1d', label: '提前 1 天' },
];

export function EventDialog({
  open,
  onOpenChange,
  event,
  defaults,
  projects,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event?: CalendarEvent | null;
  defaults?: { date?: string; time?: string };
  projects: Project[];
  onSaved: () => void;
}) {
  const { user, toast } = useApp();
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [date, setDate] = React.useState('');
  const [startTime, setStartTime] = React.useState('10:00');
  const [endTime, setEndTime] = React.useState('11:00');
  const [allDay, setAllDay] = React.useState(false);
  const [projectUid, setProjectUid] = React.useState('none');
  const [reminder, setReminder] = React.useState('none');
  const [repeat, setRepeat] = React.useState('none');
  const [scope, setScope] = React.useState<'single' | 'future'>('single');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    if (event) {
      setTitle(event.title);
      setDescription(event.description || '');
      setLocation(event.location || '');
      setDate(event.startDate);
      setStartTime(event.startTime || '10:00');
      setEndTime(event.endTime || '11:00');
      setAllDay(event.allDay);
      setProjectUid(event.projectUid || 'none');
      setReminder(event.reminderOffset || 'none');
      setRepeat(event.recurrence?.type || 'none');
    } else {
      setTitle('');
      setDescription('');
      setLocation('');
      setDate(defaults?.date || new Date().toISOString().slice(0, 10));
      setStartTime(defaults?.time || '10:00');
      setEndTime(defaults?.time ? addHour(defaults.time) : '11:00');
      setAllDay(false);
      setProjectUid('none');
      setReminder('none');
      setRepeat('none');
    }
  }, [open, event, defaults?.date, defaults?.time]);

  const submit = async (event_: React.FormEvent) => {
    event_.preventDefault();
    if (!user || !title.trim()) return;
    setBusy(true);
    try {
      const payload: any = {
        title: title.trim(),
        description: description || null,
        location: location || null,
        allDay,
        start: allDay ? date : { date, time: startTime },
        end: allDay ? date : { date, time: endTime },
        projectUid: projectUid === 'none' ? null : projectUid,
        reminderOffset: reminder === 'none' ? null : reminder,
        recurrence: { type: repeat },
      };
      if (repeat !== 'none' && event) payload.scope = scope;
      if (event) {
        await api.patch(`/calendar/events/${event.uid}`, payload);
        toast({ title: '日程已更新', tone: 'success' });
      } else {
        await mutate(user.id, {
          type: 'event.create',
          entityType: 'event',
          entityUid: 'pending',
          payload,
        });
        toast({ title: '日程已创建', tone: 'success' });
      }
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      toast({ title: '保存失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!event) return;
    const params = new URLSearchParams();
    if (scope === 'single' && event.recurrence?.type !== 'none') params.set('occurrenceDate', event.startDate);
    await api.del(`/calendar/events/${event.uid}?${params.toString()}`);
    toast({ title: scope === 'single' ? '已删除这一次' : '已删除日程', tone: 'success' });
    onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{event ? '编辑日程' : '新建日程'}</DialogTitle>
        </DialogHeader>
        <form className="space-y-3" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="event-title">标题</Label>
            <Input id="event-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：看场地" autoFocus />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="event-date">日期</Label>
              <Input id="event-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="event-start">开始</Label>
              <Input id="event-start" type="time" value={startTime} disabled={allDay} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="event-end">结束</Label>
              <Input id="event-end" type="time" value={endTime} disabled={allDay} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="size-4 rounded border-input" />
            全天
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label>项目</Label>
              <Select value={projectUid} onValueChange={setProjectUid}>
                <SelectTrigger>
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
            <div className="space-y-1.5">
              <Label>提醒</Label>
              <Select value={reminder} onValueChange={setReminder}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REMINDERS.map((r) => (
                    <SelectItem key={r.key} value={r.key}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label>重复</Label>
              <Select value={repeat} onValueChange={setRepeat}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPEAT_OPTIONS.map((r) => (
                    <SelectItem key={r.key} value={r.key}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {event && repeat !== 'none' ? (
              <div className="space-y-1.5">
                <Label>修改范围</Label>
                <Select value={scope} onValueChange={(v) => setScope(v as any)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">仅这次</SelectItem>
                    <SelectItem value="future">这次及以后</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="event-location">地点</Label>
            <Input id="event-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="可选" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="event-desc">说明</Label>
            <Textarea id="event-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="可选" />
          </div>
          <DialogFooter className="gap-2">
            {event ? (
              <Button type="button" variant="ghost" className="text-destructive" onClick={remove}>
                <Trash2 className="size-4" /> 删除
              </Button>
            ) : null}
            <Button type="submit" disabled={busy || !title.trim()}>
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function addHour(time: string) {
  const [h, m] = time.split(':').map(Number);
  return `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
