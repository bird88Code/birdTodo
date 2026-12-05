import bcrypt from 'bcryptjs';
import { ensureDatabase } from './lib/ensure-db';
import { sequelize, User, Project, Task, TaskOccurrence, Note, NoteRevision, InboxItem, Area } from '../server/src/db/models';
import { ctxOf } from '../server/src/services/base';
import { createProject } from '../server/src/services/projects';
import { createTask } from '../server/src/services/tasks';
import { createNote } from '../server/src/services/notes';
import { createInboxItem } from '../server/src/services/inbox';
import { createEvent } from '../server/src/services/calendar';
import { addLinkResource } from '../server/src/services/resources';
import { submitDraft } from '../server/src/services/ai';
import { todayInTz } from '../server/src/lib/time';

/**
 * 演示数据：一个开发项目（像素农场小游戏）与一个长期业务（视频带货试跑），
 * 外加独立的日常待办「买电池」与每周重复的「周日对账」。
 */
export async function seedDemo(email = 'laodai@example.com', password = 'workbench123') {
  const existing = await User.findOne({ where: { email } });
  if (existing) {
    return { user: existing, created: false };
  }

  const user = await User.create({
    email,
    name: '老代',
    passwordHash: await bcrypt.hash(password, 10),
    timezone: 'Asia/Shanghai',
    weekStart: 1,
    notificationPrefs: { inApp: true, push: false },
  });
  const ctx = ctxOf({ id: user.get('id') as number, timezone: 'Asia/Shanghai', weekStart: 1 });
  const today = todayInTz(ctx.tz);
  const addDays = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const nextSunday = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
    return d.toISOString().slice(0, 10);
  })();
  const lastSunday = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay() || 7));
    return d.toISOString().slice(0, 10);
  })();

  const devArea = await Area.create({ userId: ctx.userId, name: '开发' });
  const bizArea = await Area.create({ userId: ctx.userId, name: '内容电商' });

  // 项目一：开发项目
  const farm = await createProject(ctx, {
    name: '像素农场小游戏',
    description: '微信小游戏，种菜 + 合成，先做单机版验证留存，再决定是否加排行榜。',
    type: 'delivery',
    areaId: devArea.get('id') as number,
    templateKey: 'dev_project',
  });
  const farmUid = farm.project.uid;

  await createProject(ctx, {
    name: '视频带货试跑',
    description: '厨房与家居小件带货，先跑 10 条样本，跑通选品→脚本→拍摄→发布→复盘。',
    type: 'ongoing',
    areaId: bizArea.get('id') as number,
    templateKey: 'commerce_project',
  });

  await createTask(ctx, {
    name: '通关第 5 关后仍愿意再玩一次的比例 ≥ 40%',
    projectUid: farmUid,
    status: 'in_progress',
    priority: 'high',
    start: today,
    due: addDays(3),
    note: '用埋点统计每日首局与复玩间隔。',
  });
  await createTask(ctx, {
    name: '把合成动画改成骨骼动画',
    projectUid: farmUid,
    status: 'waiting',
    start: addDays(1),
    note: '等美术出素材。',
  });
  await createTask(ctx, {
    name: '提审前跑一遍机型兼容',
    projectUid: farmUid,
    status: 'in_review',
    due: addDays(-1),
  });

  const biz = await Project.findOne({ where: { userId: ctx.userId, name: '视频带货试跑' } });
  if (biz) {
    await createTask(ctx, {
      name: '选 10 个厨房收纳候选品',
      projectUid: biz.get('uid') as string,
      status: 'in_progress',
      priority: 'high',
      start: today,
      due: addDays(2),
    });
    await createTask(ctx, {
      name: '拍首条样片（收纳盒）',
      projectUid: biz.get('uid') as string,
      status: 'not_started',
      start: today,
      tags: ['拍摄'],
    });
    await createTask(ctx, {
      name: '第一条视频复盘',
      projectUid: biz.get('uid') as string,
      status: 'waiting',
      due: today,
      note: '发布 48 小时后看 3 秒完播与点击率。',
    });
  }

  // 独立日常待办
  await createTask(ctx, { name: '买电池', priority: 'low', start: today });
  const weekly = await createTask(ctx, {
    name: '周日对账',
    recurrence: { type: 'weekly', interval: 1, weekdays: [0] },
    status: 'not_started',
    start: nextSunday,
  });
  // 上一周的实例历史：让重复任务的「完成记录」在演示数据里就存在
  await TaskOccurrence.create({
    userId: ctx.userId,
    taskUid: weekly.task.uid,
    occurrenceKey: lastSunday,
    plannedFor: new Date(`${lastSunday}T00:00:00Z`),
    completedAt: new Date(`${lastSunday}T10:20:00Z`),
  });

  if (biz) {
    const bizUid = biz.get('uid') as string;
    await addLinkResource(ctx, {
      ownerType: 'project',
      ownerUid: bizUid,
      url: 'https://example.com/materials/kitchen-storage',
      filename: '选品素材（示例链接）',
    });
    // 一份待审阅的 AI 草稿：来源、提案与证据状态齐全，用于阶段 F 的审阅演示
    await submitDraft(ctx, {
      kind: 'project_update',
      projectUid: bizUid,
      baseRevision: biz.get('revision') as number,
      title: '视频带货试跑 · 素材整理草稿',
      sourceRefs: [
        {
          key: 'src-selection',
          type: 'note',
          label: '选品检查清单',
          url: 'https://example.com/materials/kitchen-storage',
        },
      ],
      proposals: [
        {
          key: 'p-size-compare',
          action: 'add_task',
          title: '整理 10 个候选品的尺寸对比表',
          sourceKeys: ['src-selection'],
          evidenceStatus: 'confirmed',
          importance: 'high',
          acceptance: '表格含长宽高与评论里被问到的三个尺寸',
        },
        {
          key: 'p-next-step',
          action: 'update_project',
          title: '拍首条样片（收纳盒）',
          sourceKeys: ['src-selection'],
          evidenceStatus: 'proposed',
        },
      ],
    });
  }

  if (biz) {
    await createNote(ctx, {
      projectUid: biz.get('uid') as string,
      title: '选品检查清单',
      bodyMarkdown: [
        '## 硬条件',
        '- 客单价 50-150',
        '- 佣金 ≥ 15%',
        '- 有 3 个以上 10 万粉账号在推',
        '',
        '## 记录',
        '- 收纳盒：79 元 / 佣金 20% / 竞品 4 个',
      ].join('\n'),
      noteType: 'workflow',
      groupName: '流程',
    });
  }

  await createEvent(ctx, {
    title: '本周内容复盘',
    start: { date: today, time: '20:00' },
    end: { date: today, time: '21:00' },
    projectUid: biz?.get('uid') as string | undefined,
    reminderOffset: '1h',
    description: '看三条样本的完播、点击与评论问题。',
  });

  await createInboxItem(ctx, {
    content: '刷到一个卖厨房收纳的号，客单价 79，佣金 20%，评论区都在问尺寸。可以先做一个同款尺寸对比的短视频。',
    link: 'https://example.com/inspiration/kitchen-storage',
    tags: ['选品', '灵感'],
  });
  await createInboxItem(ctx, { content: '小游戏可以加一个「偷菜」社交玩法，但先别做，单机跑通再说。' });

  return { user, created: true, projectUid: farmUid };
}

if (require.main === module) {
  (async () => {
    try {
      await ensureDatabase();
      await sequelize.authenticate();
      const result = await seedDemo(process.env.SEED_EMAIL || undefined, process.env.SEED_PASSWORD || undefined);
      console.log(
        result.created
          ? `[seed] 演示账号 ${process.env.SEED_EMAIL || 'laodai@example.com'} / ${process.env.SEED_PASSWORD || 'workbench123'}`
          : '[seed] 演示账号已存在，跳过'
      );
      const counts = {
        projects: await Project.count(),
        tasks: await Task.count(),
        notes: await Note.count(),
        revisions: await NoteRevision.count(),
        inbox: await InboxItem.count(),
      };
      console.log('[seed]', counts);
      await sequelize.close();
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}
