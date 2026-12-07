/**
 * 改编自 shadcn/ui sidebar-07 的 components/app-sidebar.tsx 与 page.tsx
 * 源码：github.com/shadcn-ui/ui @ f171c8ffcd10316e1133fc176d5c67cbe862c03c
 * 许可证：MIT（见 THIRD_PARTY_NOTICES.md）
 * 改动：
 *  - 示例数据换成四个主入口（今天 / 日历 / 灵感 / 项目）与「全部待办」子入口
 *  - 固定项目来自账号数据，可取消固定
 *  - 保留 SidebarProvider / SidebarInset / collapsible="icon" 结构与折叠行为
 */
import * as React from 'react';
import {
  Activity,
  CalendarDays,
  FolderKanban,
  House,
  Lightbulb,
  ListTodo,
  NotebookPen,
  Plus,
} from 'lucide-react';
import { Outlet, useNavigate } from 'react-router-dom';

import { NavMain, type NavMainItem } from './nav-main';
import { NavProjects } from './nav-projects';
import { NavUser } from './nav-user';
import { AppHeader } from './app-header';
import { MobileNav } from './mobile-nav';
import { GlobalAdd, useGlobalAdd } from './global-add';
import { SyncPanel } from './sync-panel';
import { ScrollMemory } from './scroll-memory';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { Toaster } from './toaster';
import { useApp } from '@/lib/app-context';
import { api } from '@/lib/api';

const navMain: NavMainItem[] = [
  {
    title: '首页',
    url: '/today',
    icon: House,
    match: (path) => path === '/today' || path === '/',
  },
  {
    title: '待办',
    url: '/tasks',
    icon: ListTodo,
    match: (path) => path.startsWith('/tasks') || path.startsWith('/task/'),
  },
  { title: '笔记', url: '/notes', icon: NotebookPen, match: (path) => path.startsWith('/notes') || path.startsWith('/note/') },
  {
    title: '项目',
    url: '/projects',
    icon: FolderKanban,
    match: (path) => path.startsWith('/projects') || path.startsWith('/project/'),
  },
  { title: '灵感', url: '/inbox', icon: Lightbulb, match: (path) => path.startsWith('/inbox') || path.startsWith('/ideas') },
  { title: '日历', url: '/calendar', icon: CalendarDays, match: (path) => path.startsWith('/calendar') },
  { title: '日志', url: '/logs', icon: Activity, match: (path) => path.startsWith('/logs') },
];

function readSidebarCookie(defaultOpen = true) {
  if (typeof document === 'undefined') return defaultOpen;
  const match = document.cookie.match(/(?:^|;\s*)sidebar_state=(true|false)/);
  return match ? match[1] === 'true' : defaultOpen;
}

function defaultSidebarOpen() {
  if (typeof window !== 'undefined' && window.innerWidth < 1180) return false;
  return readSidebarCookie(true);
}

export function AppShell() {
  const { pinnedProjects, reloadPinned, toast } = useApp();
  const [defaultOpen] = React.useState(defaultSidebarOpen);

  const unpin = React.useCallback(
    async (project: { uid: string; name: string }) => {
      try {
        await api.post(`/projects/${project.uid}/pin`, { pinned: false });
        await reloadPinned();
        toast({ title: '已取消固定', description: project.name, tone: 'default' });
      } catch (err: any) {
        toast({ title: '取消固定失败', description: err?.message, tone: 'error' });
      }
    },
    [reloadPinned, toast]
  );

  return (
    <GlobalAdd>
      <SidebarProvider
        defaultOpen={defaultOpen}
        style={{ '--sidebar-width': '220px', '--sidebar-width-icon': '86px' } as React.CSSProperties}
      >
        <Sidebar collapsible="icon">
          <SidebarHeader className="gap-1 px-2 pt-2">
            <SidebarMenuWrapper>
              <BrandMark />
            </SidebarMenuWrapper>
            <QuickCreate />
          </SidebarHeader>
          <SidebarContent>
            <NavMain items={navMain} />
            <NavProjects projects={pinnedProjects} onUnpin={unpin} />
          </SidebarContent>
          <SidebarFooter className="px-2 pb-2">
            <NavUser />
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <SidebarInset className="min-w-0 bg-background">
          <AppHeader trigger={<SidebarTrigger className="-ml-1" />} />
          <main className="mobile-nav-pad flex flex-1 flex-col gap-4 px-4 pb-6 pt-3 md:px-6 md:pt-4">
            <Outlet />
          </main>
        </SidebarInset>
        <MobileNav />
        <SyncPanel />
        <ScrollMemory />
        <Toaster />
      </SidebarProvider>
    </GlobalAdd>
  );
}

function SidebarMenuWrapper({ children }: { children: React.ReactNode }) {
  return <div className="group-data-[collapsible=icon]:px-0">{children}</div>;
}

function QuickCreate() {
  const { openAdd } = useGlobalAdd();
  const { state, isMobile } = useSidebar();
  const collapsed = state === 'collapsed' && !isMobile;

  return (
    <button
      type="button"
      onClick={() => openAdd()}
      className={`flex min-h-10 items-center gap-2 rounded-xl bg-[#d4dfff] px-2.5 text-sm font-semibold text-[#15399e] transition-colors hover:bg-[#c5d5ff] group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 ${
        collapsed ? 'justify-center' : ''
      }`}
      title="快速新建（Ctrl/⌘ + K）"
    >
      <Plus className="size-4 shrink-0" />
      {!collapsed ? <span className="truncate">快速新建</span> : null}
    </button>
  );
}

function BrandMark() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate('/today')}
      className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-sidebar-accent group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
      title="玄鸟待办"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#2047bd] text-sm font-semibold text-white shadow-sm">
        玄
      </span>
      <span className="grid min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
        <span className="truncate text-[15px] font-semibold leading-tight text-sidebar-foreground">玄鸟待办</span>
        <span className="truncate text-[10px] uppercase tracking-[0.14em] text-sidebar-foreground/60">birdTodo</span>
      </span>
    </button>
  );
}
