import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { User } from '../db/models';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  timezone: string;
  weekStart: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      actor?: 'user' | 'ai' | 'system';
    }
  }
}

export const AUTH_MISSING = 'auth_required';

export function newUid(prefix = ''): string {
  const raw = crypto.randomBytes(12).toString('base64url');
  return prefix ? `${prefix}_${raw}` : raw;
}

export function hashCode(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function issueSessionToken(userId: number): string {
  return jwt.sign({ sub: String(userId), type: 'session' }, config.sessionSecret, {
    expiresIn: `${config.sessionTtlDays}d`,
  });
}

export function verifySessionToken(token: string): number | null {
  try {
    const payload = jwt.verify(token, config.sessionSecret) as { sub?: string; type?: string };
    if (!payload.sub || payload.type !== 'session') return null;
    return Number(payload.sub);
  } catch {
    return null;
  }
}

export function readToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7).trim();
  const cookie = req.cookies?.[config.sessionCookie];
  if (cookie) return cookie as string;
  return null;
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  if (token) {
    const userId = verifySessionToken(token);
    if (userId) {
      const user = await User.findByPk(userId);
      if (user) {
        req.user = {
          id: user.get('id') as number,
          email: user.get('email') as string,
          name: user.get('name') as string,
          timezone: user.get('timezone') as string,
          weekStart: user.get('weekStart') as number,
        };
        req.actor = 'user';
      }
    }
  }
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ code: 'unauthorized', message: '会话已失效，请重新登录' });
    return;
  }
  next();
}

/** AI 令牌：Bearer 前缀 wb_ai_ 时走令牌校验，右边界仍然按用户过滤 */
export async function resolveAiToken(token: string) {
  const hash = hashCode(token);
  const user = await User.findOne({ where: { aiTokenHash: hash } });
  if (!user) return null;
  await user.update({ aiTokenLastUsedAt: new Date() });
  return user;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer wb_ai_')) {
    resolveAiToken(header.slice(7).trim())
      .then((user) => {
        if (!user) {
          res.status(401).json({ code: 'invalid_token', message: 'AI 令牌无效或已吊销' });
          return;
        }
        req.user = {
          id: user.get('id') as number,
          email: user.get('email') as string,
          name: user.get('name') as string,
          timezone: user.get('timezone') as string,
          weekStart: user.get('weekStart') as number,
        };
        req.actor = 'ai';
        next();
      })
      .catch(next);
    return;
  }
  requireUser(req, res, next);
}
