import * as React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, FileText, Link2, ListTodo, Loader2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { api } from '@/lib/api';
import { useApp } from '@/lib/app-context';

interface DiffRow {
  key: string;
  action: string;
  title?: string;
  changeType: string;
  existing?: any;
  preview?: string;
  versionMismatch?: boolean;
  fields?: Record<string, unknown>;
}

interface DraftDetail {
  draft: {
    uid: string;
    kind: string;
    status: string;
    title: string;
    projectUid: string | null;
    baseRevision: number | null;
    sourceRefs: { key: string; type: string; label?: string; url?: string; path?: string; commit?: string }[];
    proposals: {
      key: string;
      action: string;
      title?: string;
      evidenceStatus?: string;
      sourceKeys?: string[];
      acceptance?: string;
      importance?: string;
    }[];
    appliedResult?: any;
  };
  diff: {
    projectRevision: number | null;
    draftBaseRevision: number | null;
    rows: DiffRow[];
    summary: { newNotes: number; newTasks: number; updates: number; versionMismatch: number };
  };
}

const CHANGE_LABELS: Record<string, string> = {
  new_note: '新增资料',
  note_exists: '资料已存在',
  new_task: '新增待办',
  task_title_exists: '待办已存在',
  update_note: '更新资料',
  update_task: '更新待办',
  update_project: '更新项目',
  missing_target: '目标不存在',
};

const EVIDENCE_LABELS: Record<string, string> = {
  confirmed: '已确认',
  needs_verification: '待核实',
  proposed: '建议',
};

export function DraftReviewDialog({
  draftUid,
  onClose,
  onApplied,
}: {
  draftUid: string | null;
  onClose: () => void;
  onApplied: () => void;
}) {
  const { toast } = useApp();
  const [detail, setDetail] = React.useState<DraftDetail | null>(null);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [conflict, setConflict] = React.useState<any>(null);

  React.useEffect(() => {
    if (!draftUid) {
      setDetail(null);
      setSelected([]);
      setConflict(null);
      return;
    }
    let cancelled = false;
    api
      .get<DraftDetail>(`/ai/drafts/${draftUid}`)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setSelected(res.diff.rows.filter((r) => !r.versionMismatch && r.changeType !== 'missing_target').map((r) => r.key));
      })
      .catch((err: any) => toast({ title: '读取草稿失败', description: err?.message, tone: 'error' }));
    return () => {
      cancelled = true;
    };
  }, [draftUid, toast]);

  const apply = async (overrideRevision?: number) => {
    if (!draftUid || !selected.length) return;
    setBusy(true);
    setConflict(null);
    try {
      const res = await api.post<{ applied: boolean; result: any; draft: any }>(`/ai/drafts/${draftUid}/apply`, {
        keys: selected,
        baseRevision: overrideRevision,
      });
      const created = res.result?.created ?? { notes: [], tasks: [] };
      toast({
        title: res.applied ? '已写回项目' : '这批建议已应用过',
        description: `新增资料 ${created.notes?.length ?? 0} 篇，新增待办 ${created.tasks?.length ?? 0} 条`,
        tone: 'success',
      });
      onApplied();
      onClose();
    } catch (err: any) {
      if (err?.status === 409 || err?.code === 'version_conflict') {
        setConflict({ message: err?.message, details: err?.details });
      } else {
        toast({ title: '应用失败', description: err?.message, tone: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const rows = detail?.diff.rows ?? [];
  const mismatch = detail?.diff.summary.versionMismatch ?? 0;

  return (
    <Dialog open={Boolean(draftUid)} onOpenChange={(open) => (!open ? onClose() : null)}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>预览 AI 整理草稿</DialogTitle>
          <DialogDescription>
            只写入你勾选的建议；每条都带来源，未标「已确认」的内容需要你自己判断。
          </DialogDescription>
        </DialogHeader>

        {!detail ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" /> 正在读取草稿与差异…
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary">{detail.draft.kind}</Badge>
              <span>{detail.draft.title}</span>
              <span>· 基于项目版本 {detail.diff.draftBaseRevision ?? '—'}</span>
              <span>· 当前版本 {detail.diff.projectRevision ?? '—'}</span>
              <span>· 新增资料 {detail.diff.summary.newNotes}</span>
              <span>· 新增待办 {detail.diff.summary.newTasks}</span>
              <span>· 更新 {detail.diff.summary.updates}</span>
            </div>

            {detail.draft.sourceRefs?.length ? (
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-medium">
                  <Link2 className="size-3.5" /> 来源
                </p>
                <ul className="flex flex-wrap gap-1.5 text-[11px]">
                  {detail.draft.sourceRefs.map((ref) => (
                    <li key={ref.key} className="rounded bg-background px-1.5 py-0.5">
                      {ref.url ? (
                        <a href={ref.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                          {ref.label || ref.url}
                        </a>
                      ) : (
                        <span>
                          {ref.type}：{ref.label || ref.path || ref.key}
                        </span>
                      )}
                      {ref.commit ? <code className="ml-1 text-[10px]">{ref.commit.slice(0, 7)}</code> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {mismatch ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                有 {mismatch} 条建议针对的记录已被改动，默认不选中；重新打开对应记录确认后再决定。
              </div>
            ) : null}

            {conflict ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs">
                <p className="font-medium text-destructive">{conflict.message || '版本冲突'}</p>
                <p className="mt-1 text-muted-foreground">
                  项目在你预览期间被其他设备更新。你的草稿和项目数据都还在，选择如何处理：
                </p>
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void api.get<DraftDetail>(`/ai/drafts/${draftUid}`).then((res) => setDetail(res));
                      setConflict(null);
                    }}
                  >
                    重新预览差异
                  </Button>
                  <Button size="sm" onClick={() => apply(conflict.details?.current?.project?.revision)} disabled={busy}>
                    接受当前项目版本并应用选中项
                  </Button>
                </div>
              </div>
            ) : null}

            <ScrollArea className="max-h-[46vh] rounded-lg border">
              <ul className="divide-y">
                {rows.map((row) => {
                  const proposal = detail.draft.proposals.find((p) => p.key === row.key);
                  const checked = selected.includes(row.key);
                  const blocked = row.versionMismatch || row.changeType === 'missing_target';
                  return (
                    <li key={row.key} className={`p-3 ${blocked ? 'bg-muted/40' : ''}`}>
                      <label className="flex items-start gap-2.5">
                        <Checkbox
                          checked={checked}
                          disabled={blocked}
                          onCheckedChange={(value) =>
                            setSelected((prev) => (value ? [...prev, row.key] : prev.filter((k) => k !== row.key)))
                          }
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="h-4 px-1 text-[10px]">
                              {CHANGE_LABELS[row.changeType] || row.changeType}
                            </Badge>
                            <span className="text-sm font-medium">{row.title || '（未命名）'}</span>
                            {proposal?.evidenceStatus ? (
                              <Badge
                                variant={proposal.evidenceStatus === 'confirmed' ? 'secondary' : 'outline'}
                                className="h-4 px-1 text-[10px]"
                              >
                                {EVIDENCE_LABELS[proposal.evidenceStatus] || proposal.evidenceStatus}
                              </Badge>
                            ) : null}
                            {row.versionMismatch ? (
                              <Badge variant="destructive" className="h-4 px-1 text-[10px]">
                                版本已变
                              </Badge>
                            ) : null}
                          </div>

                          {row.action === 'update_note' && row.existing ? (
                            <div className="mt-1 grid gap-2 text-[11px] sm:grid-cols-2">
                              <div className="rounded bg-muted/50 p-2">
                                <p className="mb-1 text-muted-foreground">当前（版本 {row.existing.revision}）</p>
                                <p className="line-clamp-4 whitespace-pre-wrap">{row.existing.bodyMarkdown}</p>
                              </div>
                              <div className="rounded border border-emerald-200 bg-emerald-50/60 p-2">
                                <p className="mb-1 text-emerald-700">建议</p>
                                <p className="line-clamp-4 whitespace-pre-wrap">{row.preview}</p>
                              </div>
                            </div>
                          ) : row.preview ? (
                            <p className="mt-1 line-clamp-3 whitespace-pre-wrap rounded bg-muted/50 p-2 text-[11px] text-muted-foreground">
                              {row.preview}
                            </p>
                          ) : null}

                          {row.fields && Object.keys(row.fields).length ? (
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              字段：{Object.keys(row.fields).join('、')}
                            </p>
                          ) : null}

                          {proposal?.sourceKeys?.length ? (
                            <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                              <FileText className="size-3" /> 来源：{proposal.sourceKeys.join('、')}
                            </p>
                          ) : null}
                          {proposal?.acceptance ? (
                            <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                              <CheckCircle2 className="size-3" /> 验收：{proposal.acceptance}
                            </p>
                          ) : null}
                          {row.changeType === 'note_exists' || row.changeType === 'task_title_exists' ? (
                            <p className="mt-1 text-[10px] text-muted-foreground">同名记录已存在，应用时会跳过，不会重复创建。</p>
                          ) : null}
                        </div>
                      </label>
                    </li>
                  );
                })}
                {!rows.length ? (
                  <li className="p-6 text-center text-sm text-muted-foreground">这份草稿没有可应用的建议。</li>
                ) : null}
              </ul>
            </ScrollArea>
          </div>
        )}

        <Separator />
        <DialogFooter className="flex items-center justify-between gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">已选 {selected.length} / {rows.length} 条</span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              关闭
            </Button>
            <Button onClick={() => apply()} disabled={busy || !selected.length}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              写回项目
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
