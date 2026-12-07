import * as React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';

import App from './App';
import { AppProvider } from './lib/app-context';
import { isInstalledApp, routerKind } from './lib/platform/runtime';
import { initTheme } from './lib/theme';
import './index.css';

initTheme();

// 网页用 BrowserRouter（可分享的干净路径）；安装版用 HashRouter，
// 同一套路由表，刷新和深链接都不会落到不存在的文件上。
const Router = routerKind === 'hash' ? HashRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router>
      <AppProvider>
        <App />
      </AppProvider>
    </Router>
  </React.StrictMode>
);

// PWA：只在网页生产构建里注册；安装版没有 Service Worker，也不需要 Web Push。
if (!isInstalledApp && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* 注册失败不影响使用，下次访问再试 */
    });
  });
}
