import { Request, Response } from 'express';
import { Ctx, ctxOf } from './services/base';
import { ApiError } from './lib/errors';
import * as aiService from './services/ai';
import * as taskService from './services/tasks';
import * as projectService from './services/projects';
import * as searchService from './services/search';

const SERVER_INFO = {
  name: 'workbench',
  version: '1.0.0',
  protocolVersion: '2024-11-05',
};

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: any;
}

const TOOLS = [
  {
    name: 'list_projects',
    description: '列出当前账号的项目（含状态、类型与未完成数量）',
    inputSchema: { type: 'object', properties: { includeArchived: { type: 'boolean' } } },
  },
  {
    name: 'get_project_context',
    description: '读取项目摘要、任务、资料引用与当前版本，用于生成整理草稿',
    inputSchema: {
      type: 'object',
      properties: { projectUid: { type: 'string' } },
      required: ['projectUid'],
    },
  },
  {
    name: 'submit_project_draft',
    description: '提交结构化整理草稿（schemaVersion=1）。不会直接修改项目，需人工在界面确认',
    inputSchema: {
      type: 'object',
      properties: { draft: { type: 'object' } },
      required: ['draft'],
    },
  },
  {
    name: 'create_task',
    description: '在指定项目或日常待办中创建一条任务（普通直接任务操作）',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        projectUid: { type: 'string' },
        note: { type: 'string' },
        due: { type: 'string' },
        start: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'search',
    description: '搜索任务、项目、灵感与资料',
    inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
  },
];

async function callTool(name: string, args: any, ctx: Ctx) {
  switch (name) {
    case 'list_projects': {
      const result = await projectService.listProjects(ctx, { includeArchived: Boolean(args?.includeArchived) });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              result.items.map((p: any) => ({
                uid: p.uid,
                name: p.name,
                status: p.status,
                type: p.type,
                openCount: p.openCount,
                nextStep: p.nextStep,
              })),
              null,
              2
            ),
          },
        ],
      };
    }
    case 'get_project_context': {
      const context = await aiService.projectContext(ctx, String(args?.projectUid || ''));
      return { content: [{ type: 'text', text: JSON.stringify(context, null, 2) }] };
    }
    case 'submit_project_draft': {
      const result = await aiService.submitDraft(ctx, args?.draft ?? args);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                draftUid: result.draft.uid,
                deduped: result.deduped,
                status: result.draft.status,
                note: '草稿已保存，需在项目页的人工审阅中勾选后应用',
              },
              null,
              2
            ),
          },
        ],
      };
    }
    case 'create_task': {
      const task = await taskService.createTask(ctx, {
        name: String(args?.name || ''),
        projectUid: args?.projectUid ?? null,
        note: args?.note ?? null,
        due: args?.due ?? null,
        start: args?.start ?? null,
      });
      return { content: [{ type: 'text', text: JSON.stringify({ uid: task.task.uid, name: task.task.name, status: task.task.status }, null, 2) }] };
    }
    case 'search': {
      const result = await searchService.search(ctx, { q: String(args?.q || '') });
      return { content: [{ type: 'text', text: JSON.stringify(result.items.slice(0, 20), null, 2) }] };
    }
    default:
      throw ApiError.notFound(`未知工具：${name}`);
  }
}

/** 最小 MCP：JSON-RPC 2.0 over HTTP，令牌按账号隔离 */
export async function handleMcp(req: Request, res: Response) {
  if (!req.user) {
    res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: '需要 AI 令牌' }, id: null });
    return;
  }
  const body = req.body as JsonRpcRequest;
  if (!body || body.jsonrpc !== '2.0' || !body.method) {
    res.status(400).json({ jsonrpc: '2.0', error: { code: -32600, message: 'Invalid Request' }, id: null });
    return;
  }
  const ctx = ctxOf(req.user, 'ai');
  const id = body.id ?? null;

  try {
    if (body.method === 'initialize') {
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: SERVER_INFO.protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_INFO.name, version: SERVER_INFO.version },
        },
      });
      return;
    }
    if (body.method === 'tools/list') {
      res.json({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }
    if (body.method === 'tools/call') {
      const name = body.params?.name;
      const args = body.params?.arguments ?? {};
      const result = await callTool(name, args, ctx);
      res.json({ jsonrpc: '2.0', id, result });
      return;
    }
    if (body.method === 'ping') {
      res.json({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    res.status(200).json({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${body.method}` } });
  } catch (err: any) {
    const message = err?.message || '工具执行失败';
    res.status(200).json({
      jsonrpc: '2.0',
      id,
      result: { content: [{ type: 'text', text: `错误：${message}` }], isError: true },
    });
  }
}

export function mcpInfo(_req: Request, res: Response) {
  res.json({
    name: SERVER_INFO.name,
    version: SERVER_INFO.version,
    protocolVersion: SERVER_INFO.protocolVersion,
    transport: 'http-jsonrpc',
    authentication: 'Bearer wb_ai_…（在设置页签发）',
    tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
  });
}
