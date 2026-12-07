import path from 'node:path';
import fs from 'node:fs';
import express, { Express } from 'express';
import cookieParser from 'cookie-parser';
import { config } from './config';
import { attachUser, requireAuth } from './lib/auth';
import { buildRouter } from './routes';
import { errorHandler, notFound } from './lib/http';
import { handleMcp, mcpInfo } from './mcp';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && config.cors.origins.length && !config.cors.origins.includes(origin)) {
      res.status(403).json({ code: 'forbidden', message: '来源不被允许' });
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(cookieParser());
  app.use(attachUser);

  app.get('/healthz', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.get('/mcp', mcpInfo);
  app.post('/mcp', requireAuth, express.json({ limit: '4mb' }), handleMcp);

  // 兼容仍使用旧地址的 PWA、分享链接和 API 客户端。
  app.use(['/api/v1/birdtodo', '/api/v1/workbench'], buildRouter());

  // PWA 与静态资源
  const publicDir = path.join(config.rootDir, 'client', 'public');
  if (fs.existsSync(publicDir)) app.use(express.static(publicDir, { maxAge: '1h' }));

  const dist = config.clientDist;
  if (fs.existsSync(dist)) {
    app.use(
      express.static(dist, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    // 缺失的静态资源必须 404，不能回落成 index.html：
    // 浏览器会把 HTML 当 JS 解析而报 MIME 错误，旧缓存指向已删除的 chunk 时就是白屏。
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Not Found');
    });
    app.get(/^\/(?!api|mcp|healthz).*/, (_req, res) => {
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}
