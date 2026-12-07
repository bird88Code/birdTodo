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
  { match: /^\/today/, title: '首页' },
  { match: /^\/tasks/, title: '待办' },
  { match: /^\/notes/, title: '笔记' },
  { match: /^\/calendar/, title: '日历' },
  { match: /^\/inbox|^\/ideas/, title: '灵感' },
  { match: /^\/projects$/, title: '项目' },
  { match: /^\/project\/[^/]+/, title: '项目工作台', parent: '项目' },
  { match: /^\/logs/, title: '日志' },
  { match: /^\/task\//, title: '任务详情' },
  { match: /^\/note\//, title: '笔记' },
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
    <header className="safe-top sticky top-0 z-20 flex flex-col gap-1 border-b border-[#2047bd] bg-[#2047bd] text-white shadow-[0_1px_0_rgba(255,255,255,.08)_inset]">
      <div className="flex h-14 shrink-0 items-center gap-2 px-3 md:h-16 md:px-6">
        <span className="[&_button]:text-white [&_button:hover]:bg-white/10 [&_button:hover]:text-white">{trigger}</span>
        <Separator orientation="vertical" className="mr-1 bg-white/25 data-[orientation=vertical]:h-4" />
        <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="hidden shrink-0 text-[#dfe7ff] md:block">我的空间</span>
          <span className="hidden text-[#9db1ed] md:block">/</span>
          {current?.parent ? (
            <>
              <Link
                to={current.parent === '首页' ? '/today' : '/projects'}
                className="hidden truncate text-[#dfe7ff] hover:text-white md:block"
              >
                {current.parent}
              </Link>
              <span className="hidden text-[#9db1ed] md:block">/</span>
            </>
          ) : null}
          <span className="truncate font-semibold text-white">{current?.title ?? '首页'}</span>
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
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-white/70" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={user ? '搜索待办、项目、灵感…' : '搜索'}
                className="h-9 w-56 border-white/30 bg-white/10 pl-8 text-white placeholder:text-white/75 focus-visible:border-white/70 focus-visible:ring-white/20 lg:w-72"
                aria-label="全局搜索"
              />
            </div>
          </form>
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white md:hidden" aria-label="搜索" onClick={() => navigate('/search')}>
            <Search className="size-4" />
          </Button>
          <SyncBadge tone="onPrimary" />
          <Button size="sm" variant="secondary" className="hidden bg-[#e9efff] text-[#15399e] hover:bg-white md:inline-flex" onClick={() => openAdd()}>
            <Plus className="size-4" />
            新建
          </Button>
          <Button size="icon" variant="secondary" className="bg-[#e9efff] text-[#15399e] hover:bg-white md:hidden" aria-label="新增" onClick={() => openAdd()}>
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
    { label: '首页', to: '/today' },
    { label: '全部待办', to: '/tasks' },
  ];
  return (
    <div className="inline-flex w-full rounded-lg bg-white/[0.12] p-0.5" role="tablist" aria-label="首页与全部待办">
      {items.map((item) => {
        const active = pathname === item.to;
        return (
          <Link
            key={item.to}
            to={item.to}
            role="tab"
            aria-selected={active}
            className={`flex-1 rounded-md px-3 py-1.5 text-center text-sm ${
              active ? 'bg-white font-semibold text-[#15399e] shadow-sm' : 'text-[#dfe7ff]'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

