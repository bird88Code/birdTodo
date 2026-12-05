/**
 * 改编自 shadcn/ui sidebar-07 的 components/nav-main.tsx
 * 源码：github.com/shadcn-ui/ui @ f171c8ffcd10316e1133fc176d5c67cbe862c03c
 * 许可证：MIT（见 THIRD_PARTY_NOTICES.md）
 * 改动：链接改为 React Router 的 NavLink，活动态由当前路由驱动。
 */
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@/components/ui/sidebar';

export interface NavMainItem {
  title: string;
  url: string;
  icon?: LucideIcon;
  match?: (pathname: string) => boolean;
  items?: { title: string; url: string }[];
}

export function NavMain({ items, label = '工作台' }: { items: NavMainItem[]; label?: string }) {
  const location = useLocation();

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => {
          const active = item.match ? item.match(location.pathname) : location.pathname === item.url;
          const hasSub = Boolean(item.items?.length);
          return (
            <Collapsible key={item.title} asChild defaultOpen={active} className="group/collapsible">
              <SidebarMenuItem>
                <CollapsibleTrigger asChild>
                  <SidebarMenuButton asChild tooltip={item.title} isActive={active}>
                    <NavLink to={item.url} end={!hasSub}>
                      {item.icon ? <item.icon /> : null}
                      <span>{item.title}</span>
                      {hasSub ? (
                        <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      ) : null}
                    </NavLink>
                  </SidebarMenuButton>
                </CollapsibleTrigger>
                {hasSub ? (
                  <CollapsibleContent>
                    <SidebarMenuSub>
                      {item.items!.map((subItem) => (
                        <SidebarMenuSubItem key={subItem.title}>
                          <SidebarMenuSubButton asChild isActive={location.pathname + location.search === subItem.url || location.pathname === subItem.url}>
                            <NavLink to={subItem.url}>
                              <span>{subItem.title}</span>
                            </NavLink>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                ) : null}
              </SidebarMenuItem>
            </Collapsible>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}
