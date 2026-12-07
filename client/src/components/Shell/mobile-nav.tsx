import * as React from 'react';
import {
  Activity,
  CalendarDays,
  FolderKanban,
  House,
  Lightbulb,
  ListTodo,
  Menu,
  NotebookPen,
  Settings,
  Trash2,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useApp } from '@/lib/app-context';

const items = [
  { label: '首页', to: '/today', icon: House, match: (p: string) => p === '/today' || p === '/' },
  { label: '待办', to: '/tasks', icon: ListTodo, match: (p: string) => p.startsWith('/tasks') || p.startsWith('/task/') },
  { label: '笔记', to: '/notes', icon: NotebookPen, match: (p: string) => p.startsWith('/notes') || p.startsWith('/note/') },
  {
    label: '项目',
    to: '/projects',
    icon: FolderKanban,
    match: (p: string) => p.startsWith('/projects') || p.startsWith('/project/'),
  },
];

const moreItems = [
  { label: '灵感', to: '/inbox', icon: Lightbulb },
  { label: '日历', to: '/calendar', icon: CalendarDays },
  { label: '日志', to: '/logs', icon: Activity },
  { label: '个人设置', to: '/settings', icon: Settings },
  { label: '回收站', to: '/trash', icon: Trash2 },
];

export function MobileNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, online, pendingCount } = useApp();
  const [open, setOpen] = React.useState(false);
  const moreActive = moreItems.some((item) => location.pathname.startsWith(item.to));
  const initial = (user?.name || user?.email || '?').slice(0, 1).toUpperCase();

  return (
    <>
      <nav
        aria-label="主导航"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#d5e0fa] bg-[#f7f9fd]/95 backdrop-blur md:hidden"
      >
        {items.map((item) => {
          const active = item.match(location.pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`tap flex min-h-[3.4rem] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[10px] ${
                active ? 'font-semibold text-[#15399e]' : 'text-muted-foreground'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <span className={`grid size-8 place-items-center rounded-full ${active ? 'bg-[#e8edff]' : ''}`}>
                <Icon className="size-[18px]" />
              </span>
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`tap flex min-h-[3.4rem] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[10px] ${
            moreActive ? 'font-semibold text-[#15399e]' : 'text-muted-foreground'
          }`}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <span className={`grid size-8 place-items-center rounded-full ${moreActive ? 'bg-[#e8edff]' : ''}`}>
            <Menu className="size-[18px]" />
          </span>
          <span>更多</span>
        </button>
      </nav>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <SheetTitle className="sr-only">更多入口</SheetTitle>
          <div className="px-4 pt-2">
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-2xl border bg-card p-3 text-left"
              onClick={() => {
                setOpen(false);
                navigate('/settings');
              }}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#2047bd] text-sm font-semibold text-white">
                {initial}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{user?.name || '未登录'}</span>
                <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
              </span>
              <span className="rounded-full bg-muted px-2 py-1 text-[10px] text-muted-foreground">
                {online ? (pendingCount ? `${pendingCount} 项待同步` : '已同步') : '离线'}
              </span>
            </button>
          </div>
          <div className="grid gap-1 px-2 pb-2">
            {moreItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-accent"
                >
                  <Icon className="size-4 text-muted-foreground" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
