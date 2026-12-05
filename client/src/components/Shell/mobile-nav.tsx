import { CalendarDays, FolderKanban, Lightbulb, ListTodo, Sun } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

const items = [
  { label: '今天', to: '/today', icon: Sun, match: (p: string) => p === '/today' || p.startsWith('/tasks') },
  { label: '日历', to: '/calendar', icon: CalendarDays, match: (p: string) => p.startsWith('/calendar') },
  { label: '灵感', to: '/inbox', icon: Lightbulb, match: (p: string) => p.startsWith('/inbox') },
  { label: '项目', to: '/projects', icon: FolderKanban, match: (p: string) => p.startsWith('/projects') || p.startsWith('/project/') },
];

export function MobileNav() {
  const location = useLocation();
  return (
    <nav
      aria-label="主导航"
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t bg-background/95 backdrop-blur md:hidden"
    >
      {items.map((item) => {
        const active = item.match(location.pathname);
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            className={`tap flex min-h-[3.25rem] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] ${
              active ? 'text-primary' : 'text-muted-foreground'
            }`}
            aria-current={active ? 'page' : undefined}
          >
            <Icon className="size-5" />
            <span>{item.label}</span>
          </Link>
        );
      })}
      <Link to="/tasks" aria-label="全部待办" className="sr-only">
        <ListTodo />
      </Link>
    </nav>
  );
}
