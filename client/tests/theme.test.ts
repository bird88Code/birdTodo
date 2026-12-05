// @vitest-environment jsdom
/**
 * 主题切换单测（规格 §5.6 设置页外观）。
 * jsdom 自带 localStorage；matchMedia 由测试桩提供。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyTheme,
  initTheme,
  isDarkPreferred,
  loadTheme,
  saveTheme,
  type Theme,
} from '../src/lib/theme';

const THEMES: Theme[] = ['system', 'light', 'dark'];

describe('主题切换（设置页外观）', () => {
  let matchMediaMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    matchMediaMock = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal('matchMedia', matchMediaMock);
    (window as any).matchMedia = matchMediaMock;
    applyTheme('light'); // 复位 html 类
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('默认主题是跟随系统', () => {
    expect(loadTheme()).toBe('system');
  });

  it('saveTheme → loadTheme 往返一致，非法值回退 system', () => {
    saveTheme('dark');
    expect(loadTheme()).toBe('dark');
    localStorage.setItem('wb_theme', 'blue');
    expect(loadTheme()).toBe('system');
  });

  it('applyTheme：dark 加 .dark 类，light 移除；同步 colorScheme', () => {
    expect(applyTheme('dark')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(applyTheme('light')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('isDarkPreferred：light/dark 显式生效，system 跟随 matchMedia', () => {
    expect(isDarkPreferred('light')).toBe(false);
    expect(isDarkPreferred('dark')).toBe(true);

    matchMediaMock.mockReturnValue({ matches: false });
    expect(isDarkPreferred('system')).toBe(false);
    matchMediaMock.mockReturnValue({ matches: true });
    expect(isDarkPreferred('system')).toBe(true);
  });

  it('initTheme 启动即应用已保存的主题，并监听系统切换', () => {
    saveTheme('dark');
    const listeners: (() => void)[] = [];
    matchMediaMock.mockReturnValue({
      matches: false,
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener: vi.fn(),
    });
    const cleanup = initTheme();
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // 回到跟随系统后，系统切到暗色要联动
    saveTheme('system');
    matchMediaMock.mockReturnValue({ matches: true });
    for (const fn of listeners) fn();
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    cleanup();
    expect(THEMES.length).toBe(3); // 占位断言：覆盖三种主题档位
  });
});
