#!/usr/bin/env node
/**
 * 验收用：通过 WebView2 远程调试端口驱动安装版窗口（不占用用户桌面输入）。
 *
 *   node scripts/verify/cdp.mjs shot  out.png
 *   node scripts/verify/cdp.mjs eval  "document.title"
 *   node scripts/verify/cdp.mjs steps steps.json
 *
 * steps.json 是数组，每项支持：
 *   { "eval": "js 表达式" }        执行并打印结果（JSON）
 *   { "wait": 800 }                等待毫秒
 *   { "shot": "out/1.png" }        截图
 *   { "click": "css 选择器" }       滚动到可见并点击
 *   { "fill": ["选择器", "文本"] }  写入输入框（走 React 认可的原生 setter + input 事件）
 *
 * 端口默认 9222，可用 CDP_PORT 覆盖。
 */
import fs from 'node:fs';
import path from 'node:path';
import { WebSocket } from 'ws';

const PORT = process.env.CDP_PORT || '9222';

async function findPage() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  const pages = await res.json();
  const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
  if (!page) throw new Error('没有找到可调试的页面');
  return page;
}

async function connect() {
  const page = await findPage();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let seq = 0;
  const pending = new Map();
  const logs = [];
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    if (message.method === 'Runtime.consoleAPICalled') {
      logs.push(`[console.${message.params.type}] ${message.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      logs.push(`[exception] ${message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text}`);
      return;
    }
    if (!message.id) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(`${message.error.message}`));
    else entry.resolve(message.result);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { socket, send, page, logs };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluate(send, expression) {
  const result = await send('Runtime.evaluate', {
    expression: `(async () => { ${expression} })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || '脚本执行失败');
  }
  return result.result?.value;
}

async function screenshot(send, file) {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  return file;
}

const clickHelper = `
  const target = document.querySelector(SEL);
  if (!target) throw new Error('找不到元素 ' + SEL);
  target.scrollIntoView({block: 'center'});
  target.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true}));
  target.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
  target.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, cancelable: true}));
  target.dispatchEvent(new MouseEvent('mouseup', {bubbles: true, cancelable: true}));
  target.click();
  return true;
`;

const fillHelper = `
  const input = document.querySelector(SEL);
  if (!input) throw new Error('找不到输入框 ' + SEL);
  const value = VAL;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  const proto = input instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', {bubbles: true}));
  input.dispatchEvent(new Event('change', {bubbles: true}));
  return input.value;
`;

async function runStep(send, step) {
  if (step.wait) {
    await sleep(step.wait);
    return null;
  }
  if (step.shot) {
    const file = await screenshot(send, step.shot);
    console.log(`截图 ${file}`);
    return file;
  }
  if (step.click) {
    const value = await evaluate(send, `const SEL = ${JSON.stringify(step.click)};${clickHelper}`);
    console.log(`点击 ${step.click}`);
    return value;
  }
  if (step.fill) {
    const [selector, text] = step.fill;
    const value = await evaluate(
      send,
      `const SEL = ${JSON.stringify(selector)};const VAL = ${JSON.stringify(text)};${fillHelper}`,
    );
    console.log(`填写 ${selector} = ${JSON.stringify(value)}`);
    return value;
  }
  if (step.eval) {
    const value = await evaluate(send, step.eval);
    console.log(`结果 ${JSON.stringify(value)}`);
    return value;
  }
  if (step.cdp) {
    const [method, params] = step.cdp;
    const value = await send(method, params || {});
    console.log(`CDP ${method} 完成`);
    return value;
  }
  if (step.viewport) {
    const [width, height] = step.viewport;
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: Boolean(step.mobile),
    });
    console.log(`视口 ${width}x${height}`);
    return null;
  }
  throw new Error(`无法识别的步骤：${JSON.stringify(step)}`);
}

const [, , command, arg] = process.argv;
if (!command) {
  console.error('用法：node scripts/verify/cdp.mjs shot|eval|steps <参数>');
  process.exit(1);
}

const { socket, send, page, logs } = await connect();
await send('Page.enable');
await send('Runtime.enable');
console.log(`页面 ${page.url}`);
try {
  if (command === 'shot') {
    await screenshot(send, arg || 'verify.png');
  } else if (command === 'eval') {
    console.log(JSON.stringify(await evaluate(send, arg), null, 2));
  } else if (command === 'steps') {
    const steps = JSON.parse(fs.readFileSync(arg, 'utf8'));
    for (const step of steps) await runStep(send, step);
  } else {
    throw new Error(`未知命令 ${command}`);
  }
} finally {
  if (logs.length) {
    console.log('--- 页面日志 ---');
    for (const line of logs.slice(-40)) console.log(line);
  }
  socket.close();
}
