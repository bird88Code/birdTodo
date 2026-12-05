import * as React from 'react';
import { useLocation } from 'react-router-dom';

/**
 * 返回列表时恢复原来的滚动位置（AC-08）。
 *
 * SPA 换页时浏览器不会自动回到顶部，也不会记住上一个列表的位置：
 * - 从列表进详情 → 详情应从顶部开始
 * - 从详情返回列表 → 回到离开时的位置
 *
 * 位置按 `pathname+search` 存在 sessionStorage，只在当前标签页生效；
 * 内容异步加载时高度还不够，所以在若干帧内轮询到目标位置可达为止。
 */
const STORAGE_KEY = 'wb_scroll_positions';
const MAX_FRAMES = 30;

function readPositions(): Record<string, number> {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writePositions(map: Record<string, number>) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // sessionStorage 不可用时静默降级：只是不恢复位置
  }
}

export function ScrollMemory() {
  const location = useLocation();
  const key = `${location.pathname}${location.search}`;
  const lastKey = React.useRef(key);
  const liveScroll = React.useRef(0);

  React.useEffect(() => {
    const onScroll = () => {
      liveScroll.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  React.useLayoutEffect(() => {
    const positions = readPositions();
    const from = lastKey.current;
    if (from !== key) {
      // 先记下离开页面的位置，再决定新页面落在哪
      positions[from] = liveScroll.current;
      writePositions(positions);
      lastKey.current = key;
    }

    const target = key === from ? liveScroll.current : positions[key] ?? 0;
    if (target === 0) {
      window.scrollTo({ top: 0 });
      return;
    }

    let frame = 0;
    let raf = 0;
    const tick = () => {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (target <= max || frame >= MAX_FRAMES) {
        window.scrollTo({ top: Math.min(target, max) });
        return;
      }
      frame += 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [key]);

  return null;
}
