import * as React from 'react';
import { Plus, Search } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SyncBadge } from './nav-user';
import { useGlobalAdd } from './global-add';
import { useApp } from '@/lib/app-context';

const TITLES: { match: RegExp; title: string; parent?: string }[] = [
  { match: /^\/today/, title: '今天' },
  { match: /^\/tasks/, title: '全部待办', parent: '今天' },
  { match: /^\/calendar/, title: '日历' },
  { match: /^\/inbox|^\/ideas/, title: '灵感' },
  { match: /^\/projects$/, title: '项目' },
  { match: /^\/project\/[^/]+/, title: '项目工作区', parent: '项目' },
  { match: /^\/task\//, title: '任务详情' },
  { match: /^\/note\//, title: '资料' },
  { match: /^\/search/, title: '搜索' },
  { match: /^\/settings/, title: '设置' },
  { match: /^\/trash/, title: '回收站' },
];

export function AppHeader({ trigger }: { trigger: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { openAdd } = useGlobalAdd();
  const { user } = useApp();
  const [q, setQ] = React.useState('');
  const current = TITLES.find((t) => t.match.test(location.pathname));
  const isTodayScope = location.pathname === '/today' || location.pathname === '/tasks';

  return (
    <header className="sticky top-0 z-20 flex flex-col gap-1 bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="flex h-14 shrink-0 items-center gap-2 px-3 md:h-16 md:px-6">
        {trigger}
        <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
        <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm">
          <Link to="/today" className="hidden shrink-0 text-muted-foreground hover:text-foreground md:block">
            工作台
          </Link>
          <span className="hidden text-muted-foreground md:block">/</span>
          {current?.parent ? (
            <>
              <Link
                to={current.parent === '今天' ? '/today' : '/projects'}
                className="hidden truncate text-muted-foreground hover:text-foreground md:block"
              >
                {current.parent}
              </Link>
              <span className="hidden text-muted-foreground md:block">/</span>
            </>
          ) : null}
          <span className="truncate font-medium">{current?.title ?? '今天'}</span>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <form
            className="hidden md:block"
            onSubmit={(event) => {
              event.preventDefault();
              if (!q.trim()) return;
              navigate(`/search?q=${encodeURIComponent(q.trim())}`);
            }}
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={user ? '搜索任务、项目、灵感…' : '搜索'}
                className="h-9 w-56 pl-8 lg:w-72"
                aria-label="全局搜索"
              />
            </div>
          </form>
          <Button variant="ghost" size="icon" className="md:hidden" aria-label="搜索" onClick={() => navigate('/search')}>
            <Search className="size-4" />
          </Button>
          <SyncBadge />
          <Button size="sm" className="hidden md:inline-flex" onClick={() => openAdd()}>
            <Plus className="size-4" />
            新增
          </Button>
          <Button size="icon" className="md:hidden" aria-label="新增" onClick={() => openAdd()}>
            <Plus className="size-4" />
          </Button>
        </div>
      </div>
      {isTodayScope ? (
        <div className="flex items-center gap-1 px-3 pb-2 md:hidden">
          <ScopeSwitch pathname={location.pathname} />
        </div>
      ) : null}
    </header>
  );
}

function ScopeSwitch({ pathname }: { pathname: string }) {
  const items = [
    { label: '今天', to: '/today' },
    { label: '全部待办', to: '/tasks' },
  ];
  return (
    <div className="inline-flex w-full rounded-lg bg-muted p-0.5" role="tablist" aria-label="今天与全部待办">
      {items.map((item) => {
        const active = pathname === item.to;
        return (
          <Link
            key={item.to}
            to={item.to}
            role="tab"
            aria-selected={active}
            className={`flex-1 rounded-md px-3 py-1.5 text-center text-sm ${active ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

