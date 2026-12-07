import { clearSessionToken } from './platform/credentials';
import { cacheRead, cacheWrite } from './platform/cache';
import { API_PREFIX, apiOrigin } from './platform/runtime';
import { platformFetch } from './platform/transport';

export interface ApiErrorShape {
  code: string;
  message: string;
  fields?: Record<string, string>;
  details?: any;
}

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  details?: any;
  /** 命中了本地缓存：界面可以提示「离线，显示上次结果」 */
  fromCache?: boolean;
  constructor(status: number, body: ApiErrorShape) {
    super(body?.message || '请求失败');
    this.status = status;
    this.code = body?.code || 'error';
    this.fields = body?.fields;
    this.details = body?.details;
  }
}

const BASE = API_PREFIX;

/** 最近一次请求是否由本地缓存应答，供界面标注「离线，显示上次结果」。 */
let servedFromCache = false;
export function consumeCacheFlag() {
  const value = servedFromCache;
  servedFromCache = false;
  return value;
}

let sessionExpiredHandler: (() => void) | null = null;
export function onSessionExpired(fn: () => void) {
  sessionExpiredHandler = fn;
}

async function parse(res: Response) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function apiFetch<T = any>(
  path: string,
  options: { method?: string; body?: unknown; query?: Record<string, unknown> } = {}
): Promise<T> {
  const url = new URL(`${BASE}${path}`, apiOrigin || window.location.origin);
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const method = options.method || (body ? 'POST' : 'GET');
  const cacheable = method === 'GET';
  servedFromCache = false;

  let res: Response;
  try {
    res = await platformFetch(url.toString(), { method, headers, body });
  } catch (err: any) {
    // 请求没发出去（断网、域名不可达、连接被重置）。安装版先用本地缓存顶住，
    // 是否进入待同步队列由 offline.mutate 决定，不要替调用方承诺已入队。
    if (cacheable) {
      const cached = await cacheRead<T>(url.toString());
      if (cached !== undefined) {
        servedFromCache = true;
        const error = new ApiError(0, { code: 'offline_cached', message: '当前处于离线状态，显示的是上次加载的内容' });
        error.fromCache = true;
        if (cached === null) throw error;
        return cached as T;
      }
    }
    throw new ApiError(0, { code: 'offline', message: '无法连接服务器，请检查网络后重试' });
  }

  if (res.status === 401) {
    void clearSessionToken();
    sessionExpiredHandler?.();
    throw new ApiError(401, { code: 'unauthorized', message: '会话已失效，请重新登录' });
  }
  if (!res.ok) {
    const parsed = (await parse(res)) as ApiErrorShape;
    throw new ApiError(res.status, parsed || { code: 'error', message: `请求失败（${res.status}）` });
  }
  if (res.status === 204) return null as T;
  const data = (await parse(res)) as T;
  if (cacheable) void cacheWrite(url.toString(), data);
  return data;
}

export const api = {
  get: <T = any>(path: string, query?: Record<string, unknown>) => apiFetch<T>(path, { query }),
  post: <T = any>(path: string, body?: unknown) => apiFetch<T>(path, { method: 'POST', body }),
  patch: <T = any>(path: string, body?: unknown) => apiFetch<T>(path, { method: 'PATCH', body }),
  del: <T = any>(path: string, query?: Record<string, unknown>) => apiFetch<T>(path, { method: 'DELETE', query }),
};

export interface Task {
  uid: string;
  name: string;
  note: string;
  status: string;
  statusCode: number;
  statusLabel: string;
  priority: 'low' | 'medium' | 'high';
  tags: string[];
  projectUid: string | null;
  parentUid: string | null;
  isChecklistItem: boolean;
  startDate: string | null;
  startTime: string | null;
  startHasTime: boolean;
  startAt: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dueHasTime: boolean;
  dueAt: string | null;
  deferUntil: string | null;
  reminderOffset: string | null;
  reminderAt: string | null;
  recurrence: {
    type: string;
    interval: number | null;
    weekdays: number[] | null;
    monthDay: number | null;
    weekOfMonth: number | null;
    weekday: number | null;
    endDate: string | null;
    endCount?: number | null;
    completionBased?: boolean;
  };
  deliveryAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  deletedAt: string | null;
  revision: number;
  isOverdue?: boolean;
  sameDayDue?: boolean;
  createdAt?: string;
  updatedAt?: string;
  subtasks?: Task[];
  checklist?: Task[];
  occurrences?: {
    occurrenceKey: string;
    plannedFor: string | null;
    completedAt: string | null;
    skippedAt?: string | null;
    exception?: { action: string; from: string; to: string } | null;
  }[];
  recurrencePreview?: string[];
}

export interface Project {
  uid: string;
  name: string;
  description: string;
  status: string;
  type: 'delivery' | 'ongoing';
  nextStepText: string;
  nextTaskUid: string | null;
  nextStep?: { uid: string | null; name: string } | null;
  wipLimit: number | null;
  pinned: boolean;
  pinOrder: number;
  archivedAt: string | null;
  openCount?: number;
  reviewCount?: number;
  doneCount?: number;
  progress?: number;
  overdueCount?: number;
  revision: number;
  lastReviewAt?: string | null;
  nextReviewAt?: string | null;
  reviewCadenceDays?: number | null;
  riskNote?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface InboxItem {
  uid: string;
  title: string;
  content: string;
  link: string | null;
  attachments: any[];
  tags: string[];
  status: 'inbox' | 'archived' | 'converted';
  pinned: boolean;
  convertedType: string | null;
  convertedUid: string | null;
  displayTitle?: string;
  links?: { targetType: string; targetUid: string }[];
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface Note {
  uid: string;
  title: string;
  bodyMarkdown: string;
  noteType: string;
  projectUid: string | null;
  groupName: string | null;
  groupOrder: number;
  currentRevision: number;
  revision: number;
  templateKey?: string | null;
  sourceRefs?: unknown[];
  createdAt?: string;
  updatedAt: string;
}

export interface CalendarEvent {
  uid: string;
  title: string;
  description?: string;
  location?: string;
  allDay: boolean;
  startAt: string;
  endAt: string | null;
  startDate: string;
  startTime: string | null;
  endDate?: string | null;
  endTime?: string | null;
  source: string;
  projectUid: string | null;
  recurrence?: any;
  exception?: any;
  reminderOffset?: string | null;
  reminderAt?: string | null;
  editable?: boolean;
  occurrenceDate?: string;
  continuesFrom?: boolean;
  continuesTo?: boolean;
  revision: number;
}

export interface CalendarItem {
  kind: 'task' | 'task_due' | 'task_projection' | 'event' | 'feed_event';
  date: string;
  hasTime: boolean;
  time: string | null;
  task?: Task;
  event?: any;
  feedUid?: string;
  feedName?: string;
  color?: string;
  editable: boolean;
  isDueMarker: boolean;
}

export interface TodayPayload {
  date: string;
  timezone: string;
  overdue: Task[];
  plannedToday: Task[];
  completedToday: Task[];
  events: CalendarEvent[];
  counts: { overdue: number; today: number; completed: number; events: number };
}
