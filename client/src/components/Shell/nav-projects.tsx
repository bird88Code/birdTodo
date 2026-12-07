/**
 * 改编自 shadcn/ui sidebar-07 的 components/nav-projects.tsx
 * 源码：github.com/shadcn-ui/ui @ f171c8ffcd10316e1133fc176d5c67cbe862c03c
 * 许可证：MIT（见 THIRD_PARTY_NOTICES.md）
 * 改动：接入真实固定项目、折叠后保留一个下拉入口，操作改为打开 / 取消固定。
 */
import { Folder, MoreHorizontal, Pin, PinOff, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { Project } from '@/lib/api';

export function NavProjects({
  projects,
  onUnpin,
  icon: Icon = Folder,
}: {
  projects: Project[];
  onUnpin: (project: Project) => void;
  icon?: LucideIcon;
}) {
  const { isMobile, state } = useSidebar();
  const navigate = useNavigate();
  const collapsed = state === 'collapsed' && !isMobile;

  if (!projects.length) return null;

  // 折叠为图标后，固定项目保留一个可展开的下拉入口
  if (collapsed) {
    return (
      <SidebarGroup className="p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton tooltip="固定项目">
                  <Icon />
                  <span>固定项目</span>
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" className="w-56 rounded-lg">
                <DropdownMenuLabel>固定项目（{projects.length}）</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {projects.map((project) => (
                  <DropdownMenuItem key={project.uid} onSelect={() => navigate(`/project/${project.uid}`)}>
                    <Folder className="text-muted-foreground" />
                    <span className="truncate">{project.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    );
  }

  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>我的项目</SidebarGroupLabel>
      <SidebarMenu>
        {projects.map((item, index) => (
          <SidebarMenuItem key={item.uid}>
            <SidebarMenuButton asChild>
              <a
                href={`/project/${item.uid}`}
                onClick={(event) => {
                  event.preventDefault();
                  navigate(`/project/${item.uid}`);
                }}
              >
                <span className={`size-2.5 shrink-0 rounded-full ${projectDotClass(index)}`} aria-hidden />
                <span>{item.name}</span>
              </a>
            </SidebarMenuButton>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuAction showOnHover>
                  <MoreHorizontal />
                  <span className="sr-only">更多</span>
                </SidebarMenuAction>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-48 rounded-lg" side={isMobile ? 'bottom' : 'right'} align={isMobile ? 'end' : 'start'}>
                <DropdownMenuItem onSelect={() => navigate(`/project/${item.uid}`)}>
                  <Folder className="text-muted-foreground" />
                  <span>打开项目</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate(`/project/${item.uid}?tab=docs`)}>
                  <Pin className="text-muted-foreground" />
                  <span>查看资料</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => onUnpin(item)}>
                  <PinOff className="text-muted-foreground" />
                  <span>取消固定</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}

function DropdownMenuLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{children}</div>;
}

function projectDotClass(index: number) {
  return ['bg-[#8d5bb8]', 'bg-[#2f7d5b]', 'bg-[#b87918]', 'bg-[#2c56c9]'][index % 4];
}
