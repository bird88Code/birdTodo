/**
 * 本地 UI 冒烟检查：用系统 Chrome 的无头模式打开构建产物，
 * 登录后逐页截图并把控制台错误打印出来。
 *
 * 用法：node scripts/ui-check.mjs [baseUrl]
 * 产物：artifacts/ui/*.png
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const DEMO_LOGIN = {
  email: process.env.SEED_EMAIL || 'demo@example.com',
  password: process.env.SEED_PASSWORD || 'birdtodo123',
};

const BASE = process.argv[2] || 'http://127.0.0.1:4000';
const PORT = 9223;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve('artifacts', 'ui');
const PROFILE = path.resolve(process.env.UI_CHECK_PROFILE || 'data/chrome-profile');

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,960',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

async function waitForEndpoint() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return (await res.json()).webSocketDebuggerUrl;
    } catch {
      /* 还没起来 */
    }
    await delay(500);
  }
  throw new Error('Chrome 调试端口未就绪');
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    this.logs = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.logs.push(`${msg.params.entry.text} ${msg.params.entry.url || ''}`);
      }
    });
  }

  send(method, params = {}) {
    const id = (this.id += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`${method} 超时`));
        }
      }, 20000);
    });
  }
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  const cdp = new Cdp(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  return { cdp, ws };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result?.value;
}

async function goto(cdp, url) {
  await cdp.send('Page.navigate', { url });
  for (let i = 0; i < 40; i += 1) {
    await delay(250);
    const ready = await evaluate(cdp, 'document.readyState').catch(() => 'loading');
    if (ready === 'complete') break;
  }
  await delay(1600);
}

async function shot(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(OUT, `${name}.png`);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return path.relative(process.cwd(), file).split(path.sep).join('/');
}

const PAGES = [
  ['today', '/today'],
  ['tasks', '/tasks'],
  ['calendar', '/calendar'],
  ['inbox', '/inbox'],
  ['projects', '/projects'],
  ['settings', '/settings'],
  ['trash', '/trash'],
];

async function main() {
  await waitForEndpoint();
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
  const target = await res.json();
  const { cdp, ws } = await connect(target);

  await goto(cdp, `${BASE}/login`);
  const brand = await evaluate(cdp, `(async () => {
    const manifest = await fetch('/manifest.webmanifest').then((res) => res.json());
    return { pageTitle: document.title, heading: document.querySelector('h1')?.textContent, manifest };
  })()`);
  if (brand.pageTitle !== '玄鸟待办' || brand.heading !== '玄鸟待办' ||
      brand.manifest.name !== '玄鸟待办' || brand.manifest.short_name !== '玄鸟待办') {
    throw new Error('登录页或 PWA 清单的应用名不匹配');
  }
  await shot(cdp, '00-login');

  const loginStatus = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify(${JSON.stringify(DEMO_LOGIN)})}).then(r=>r.status)`
  );
  if (loginStatus !== 200) throw new Error(`演示账号登录失败（HTTP ${loginStatus}）`);
  console.log('login status:', loginStatus);

  const summary = [];
  for (const [name, url] of PAGES) {
    await goto(cdp, `${BASE}${url}`);
    const text = await evaluate(cdp, 'document.body.innerText.slice(0, 700)');
    const file = await shot(cdp, name);
    summary.push({ name, url, file, text });
  }

  // 项目详情：取第一个项目
  const projectUid = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/projects',{credentials:'include'}).then(r=>r.json()).then(d=>d.items[0]?.uid||null)`
  );
  if (projectUid) {
    for (const tab of ['overview', 'tasks', 'docs', 'reviews']) {
      await goto(cdp, `${BASE}/project/${projectUid}?tab=${tab}`);
      await shot(cdp, `project-${tab}`);
    }
    summary.push({ name: 'project', url: `/project/${projectUid}`, text: await evaluate(cdp, 'document.body.innerText.slice(0,400)') });
  }

  const taskUid = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/tasks?scope=all&limit=1',{credentials:'include'}).then(r=>r.json()).then(d=>d.items[0]?.uid||null)`
  );
  if (taskUid) {
    await goto(cdp, `${BASE}/task/${taskUid}`);
    await shot(cdp, 'task-detail');
  }

  // AC-08：列表滚到中间 → 打开任务详情 → 返回，滚动位置应回到原处
  // 视口压到 620 高，让 8 条任务超出首屏，才测得出来
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1200,
    height: 620,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await goto(cdp, `${BASE}/tasks`);
  await delay(1400);
  const scrollBefore = await evaluate(
    cdp,
    `(async()=>{window.scrollTo(0,700);await new Promise(r=>setTimeout(r,400));return Math.round(window.scrollY)})()`
  );
  const clickedDetail = await evaluate(
    cdp,
    `(()=>{
      const target=[...document.querySelectorAll('button')].find(b=>b.className.includes('line-clamp-2'));
      if(!target) return false;
      target.click();
      return true;
    })()`
  );
  await delay(1600);
  const detailUrl = await evaluate(cdp, 'location.pathname');
  await evaluate(cdp, 'history.back()');
  await delay(1800);
  const scrollAfter = await evaluate(cdp, 'Math.round(window.scrollY)');
  const scrollCheck = { scrollBefore, clickedDetail, detailUrl, scrollAfter };
  await cdp.send('Emulation.clearDeviceMetricsOverride');

  // AC-24：断网新建一条待办 → 进队列 → 联网补传，只落一条
  await goto(cdp, `${BASE}/today`);
  await delay(1200);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  const offlineName = `离线补传检查 ${Date.now()}`;
  await evaluate(cdp, `window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));true`);
  await delay(700);
  const filled = await evaluate(
    cdp,
    `(()=>{
      const dlg=document.querySelector('[role=dialog]');
      const input=dlg && dlg.querySelector('input');
      if(!input) return false;
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      setter.call(input,${JSON.stringify(offlineName)});
      input.dispatchEvent(new Event('input',{bubbles:true}));
      return true;
    })()`
  );
  await delay(300);
  const submitted = await evaluate(
    cdp,
    `(()=>{
      const dlg=document.querySelector('[role=dialog]');
      if(!dlg) return false;
      const btn=[...dlg.querySelectorAll('button')].find(b=>/保存|新增|创建/.test(b.textContent||''));
      if(!btn) return false;
      btn.click();
      return true;
    })()`
  );
  await delay(1200);
  const queuedCount = await evaluate(
    cdp,
    `new Promise((resolve)=>{const req=indexedDB.open('workbench');req.onerror=()=>resolve(-1);req.onsuccess=()=>{const db=req.result;if(!db.objectStoreNames.contains('queue'))return resolve(0);const c=db.transaction('queue').objectStore('queue').count();c.onsuccess=()=>resolve(c.result);c.onerror=()=>resolve(-1);};})`
  );
  // AC-24 补充：断网状态下刷新页面（等同重启浏览器）→ 队列必须还在 IndexedDB 里
  const readQueue = `new Promise((resolve)=>{const req=indexedDB.open('workbench');req.onerror=()=>resolve(-1);req.onsuccess=()=>{const db=req.result;if(!db.objectStoreNames.contains('queue'))return resolve(0);const c=db.transaction('queue').objectStore('queue').count();c.onsuccess=()=>resolve(c.result);c.onerror=()=>resolve(-1);};})`;
  await cdp.send('Page.reload', { ignoreCache: false });
  await delay(3000);
  const shellOffline = await evaluate(
    cdp,
    `(()=>{try{return Boolean(document.querySelector('aside, [data-sidebar], nav'))&&document.title.length>0}catch{return false}})()`
  );
  const queueAfterReload = await evaluate(cdp, readQueue);

  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  // 联网后重载：应用挂载时会自动 syncNow()，验证「重启浏览器后补传」这条路径
  await goto(cdp, `${BASE}/today`);
  await delay(5000);
  const queueAfter = await evaluate(cdp, readQueue);
  const synced = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/tasks?scope=all&limit=200',{credentials:'include'}).then(r=>r.json()).then(d=>d.items.filter(t=>t.name===${JSON.stringify(offlineName)}).length)`
  );
  const offlineCheck = {
    offlineName,
    filled,
    submitted,
    queuedCount,
    shellOffline,
    queueAfterReload,
    queueAfter,
    synced,
  };
  // 清掉本次造的检查数据，避免演示账号越跑越脏
  offlineCheck.cleaned = await evaluate(
    cdp,
    `(async()=>{
      const list=await fetch('/api/v1/birdtodo/tasks?scope=all&limit=200',{credentials:'include'}).then(r=>r.json());
      const hit=list.items.find(t=>t.name===${JSON.stringify(offlineName)});
      if(!hit) return false;
      const res=await fetch('/api/v1/birdtodo/tasks/'+hit.uid+'/delete',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'});
      return res.status===200;
    })()`
  );

  const noteUid = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/notes?limit=1',{credentials:'include'}).then(r=>r.json()).then(d=>d.items[0]?.uid||null)`
  );
  if (noteUid) {
    await goto(cdp, `${BASE}/note/${noteUid}`);
    await shot(cdp, 'note-detail');
  }

  // AC-07：只用键盘完成一次状态切换（Tab 到复选框 + 空格），再切回来
  const keyboardName = `键盘检查 ${Date.now()}`;
  const keyboardUid = await evaluate(
    cdp,
    `fetch('/api/v1/birdtodo/tasks',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:${JSON.stringify(keyboardName)}})}).then(r=>r.json()).then(d=>d.task?.uid||null)`
  );
  let keyboardCheck = { keyboardName, keyboardUid, focused: false, checkedAfterSpace: null, checkedAfterSecondSpace: null };
  if (keyboardUid) {
    await goto(cdp, `${BASE}/tasks`);
    await delay(1400);
    keyboardCheck.focused = await evaluate(
      cdp,
      `(()=>{
        const box=[...document.querySelectorAll('[role=checkbox]')].find(el=>((el.getAttribute('aria-label')||'').includes(${JSON.stringify(keyboardName)})));
        if(!box) return false;
        box.setAttribute('data-kb-check','1');
        box.focus();
        return document.activeElement===box;
      })()`
    );
    const pressSpace = async () => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
    };
    await pressSpace();
    await delay(1100);
    keyboardCheck.statusAfterSpace = await evaluate(
      cdp,
      `fetch('/api/v1/birdtodo/tasks/'+${JSON.stringify(keyboardUid)},{credentials:'include'}).then(r=>r.json()).then(d=>d.status||d.task?.status||null)`
    );
    // 完成后该行会移出「未完成」筛选，回车重开用接口还原，避免污染数据
    keyboardCheck.statusAfterReopen = await evaluate(
      cdp,
      `fetch('/api/v1/birdtodo/tasks/'+${JSON.stringify(keyboardUid)}+'/reopen',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.json()).then(d=>d.status||d.task?.status||null)`
    );
    keyboardCheck.cleaned = await evaluate(
      cdp,
      `fetch('/api/v1/birdtodo/tasks/'+${JSON.stringify(keyboardUid)}+'/delete',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.status===200)`
    );
  }

  // AC-07 补充：纯 Tab 遍历（不点鼠标）走完首屏可用控件，再 Shift+Tab 回到上一站
  const focusSig = `(()=>{
    const el=document.activeElement;
    if(!el||el===document.body||el===document.documentElement) return null;
    const cs=getComputedStyle(el);
    return {
      tag:el.tagName,
      role:el.getAttribute('role')||'',
      label:(el.getAttribute('aria-label')||el.textContent||el.getAttribute('title')||'').trim().replace(/\\s+/g,' ').slice(0,28),
      ring: cs.outlineStyle!=='none'||cs.boxShadow!=='none'
    };
  })()`;
  const pressTab = async (shift = false) => {
    const modifiers = shift ? 8 : 0;
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
      modifiers,
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
      modifiers,
    });
  };
  await goto(cdp, `${BASE}/tasks`);
  await delay(1400);
  await evaluate(cdp, 'document.activeElement && document.activeElement.blur(); true');
  const tabStops = [];
  for (let i = 0; i < 10; i += 1) {
    await pressTab();
    await delay(120);
    tabStops.push(await evaluate(cdp, focusSig));
  }
  await pressTab(true);
  await delay(180);
  const shifted = await evaluate(cdp, focusSig);
  const labels = tabStops.filter(Boolean).map((s) => `${s.tag}:${s.label}`);
  const prev = tabStops[tabStops.length - 2];
  const tabCheck = {
    stops: tabStops.length,
    distinct: new Set(labels).size,
    lostFocus: tabStops.some((s) => s === null),
    ringVisible: tabStops.filter(Boolean).every((s) => s.ring),
    navReachable: ['今天', '日历', '灵感', '项目'].filter((t) => tabStops.some((s) => s && s.label.includes(t))),
    shiftTabReturnsPrev: Boolean(shifted && prev && shifted.tag === prev.tag && shifted.label === prev.label),
    sample: labels.slice(0, 10),
  };

  // 手机视口：确认底栏和「全部待办」，再补关键页
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  const mobilePages = [
    ['mobile-today', '/today'],
    ['mobile-tasks', '/tasks'],
    ['mobile-calendar', '/calendar'],
    ['mobile-inbox', '/inbox'],
    ['mobile-settings', '/settings'],
  ];
  if (projectUid) mobilePages.push(['mobile-project', `/project/${projectUid}`]);
  const mobile = {};
  for (const [name, url] of mobilePages) {
    await goto(cdp, `${BASE}${url}`);
    await shot(cdp, name);
    mobile[name] = await evaluate(cdp, 'document.body.innerText.slice(0, 400)');
  }

  await cdp.send('Emulation.clearDeviceMetricsOverride');
  ws.close();

  console.log(
    JSON.stringify(
      { summary, mobile, scrollCheck, offlineCheck, keyboardCheck, tabCheck, errors: cdp.errors, logs: cdp.logs },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('UI 检查失败：', err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    chrome.kill();
    await delay(300);
  });
