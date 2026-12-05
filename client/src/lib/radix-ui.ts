/**
 * shadcn/ui v4 组件使用统一 `radix-ui` 包名导入。
 * 本项目按规格使用独立的 @radix-ui/react-* 包，这里做一层同名适配，
 * 使上游组件源码可以尽量按原样保留。
 */
import * as SlotPrimitive from '@radix-ui/react-slot';

/** shadcn v4 用 `Slot.Root` 引用，独立包导出的是组件本身，这里补一个命名空间。 */
export const Slot = { Root: SlotPrimitive.Slot };
export * as Checkbox from '@radix-ui/react-checkbox';
export * as Collapsible from '@radix-ui/react-collapsible';
export * as Dialog from '@radix-ui/react-dialog';
export * as DropdownMenu from '@radix-ui/react-dropdown-menu';
export * as Label from '@radix-ui/react-label';
export * as Popover from '@radix-ui/react-popover';
export * as ScrollArea from '@radix-ui/react-scroll-area';
export * as Select from '@radix-ui/react-select';
export * as Separator from '@radix-ui/react-separator';
export * as Switch from '@radix-ui/react-switch';
export * as Tabs from '@radix-ui/react-tabs';
export * as Tooltip from '@radix-ui/react-tooltip';
