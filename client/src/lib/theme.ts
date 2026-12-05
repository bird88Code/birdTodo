/**
 * 主题切换：system 跟随系统（监听 prefers-color-scheme），light / dark 显式指定。
 * 偏好存 localStorage（key: wb_theme）；Tailwind 已配置 darkMode: ['class']，
 * 切换即给 <html> 增删 .dark 类。
 */

export type Theme = 'system' | 'light' | 'dark';

const KEY = 'wb_theme';
const VALID: Theme[] = ['system', 'light', 'dark'];

export function loadTheme(): Theme {
  try {
    const raw = localStorage.getItem(KEY) as Theme | null;
    return raw && VALID.includes(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // 隐私模式等场景写不进去就只影响本次会话
  }
}

/** 当前是否应显示暗色（system 模式按系统偏好） */
export function isDarkPreferred(theme: Theme): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
}

/** 把主题应用到 <html> 的 .dark 类上；返回实际的明暗结果 */
export function applyTheme(theme: Theme): 'light' | 'dark' {
  const dark = isDarkPreferred(theme);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  return dark ? 'dark' : 'light';
}

/**
 * 应用主题并挂上系统偏好监听。返回清理函数（应用里常驻，测试用）。
 */
export function initTheme(): () => void {
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (loadTheme() === 'system') applyTheme('system');
  };
  media?.addEventListener?.('change', onChange);
  applyTheme(loadTheme());
  return () => media?.removeEventListener?.('change', onChange);
}
