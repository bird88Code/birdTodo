export interface NoteTemplate {
  key: string;
  title: string;
  noteType: 'overview' | 'spec' | 'workflow' | 'review' | 'note';
  body: string;
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    key: 'project_brief',
    title: '项目说明',
    noteType: 'overview',
    body: [
      '## 这是什么',
      '（一句话说明这个项目为谁解决什么问题）',
      '',
      '## 当前状态',
      '- 阶段：',
      '- 下一步：',
      '',
      '## 边界',
      '- 做什么：',
      '- 不做什么：',
    ].join('\n'),
  },
  {
    key: 'feature_spec',
    title: '功能规格',
    noteType: 'spec',
    body: [
      '## 功能清单',
      '| 功能 | 状态 | 验收方式 |',
      '| --- | --- | --- |',
      '|  |  |  |',
      '',
      '## 流程',
      '1. ',
      '2. ',
      '',
      '## 待确认',
      '- ',
    ].join('\n'),
  },
  {
    key: 'ops_playbook',
    title: '运营流程',
    noteType: 'workflow',
    body: [
      '## 流程',
      '选品 → 写脚本 → 拍摄 → 剪辑 → 发布 → 复盘',
      '',
      '## 每步要点',
      '1. 选品：',
      '2. 脚本：',
      '3. 拍摄：',
      '4. 发布：',
      '',
      '## 常见问题',
      '- ',
    ].join('\n'),
  },
  {
    key: 'retro',
    title: '复盘',
    noteType: 'review',
    body: [
      '## 本次范围',
      '- 周期：',
      '- 版本：',
      '',
      '## 完成的事',
      '- ',
      '',
      '## 结果与数据',
      '- ',
      '',
      '## 下次行动',
      '- ',
    ].join('\n'),
  },
];

export interface ProjectTemplate {
  key: string;
  name: string;
  type: 'delivery' | 'ongoing';
  description: string;
  notes: string[];
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    key: 'dev_project',
    name: '新开发项目',
    type: 'delivery',
    description: '有明确交付的开发项目：仓库、版本目标、功能清单与验收。',
    notes: ['project_brief', 'feature_spec'],
  },
  {
    key: 'commerce_project',
    name: '新带货业务',
    type: 'ongoing',
    description: '长期维护的内容电商业务：流程、素材、脚本、结果与复盘。',
    notes: ['project_brief', 'ops_playbook'],
  },
];

export function findNoteTemplate(key: string) {
  return NOTE_TEMPLATES.find((t) => t.key === key) ?? null;
}

export function findProjectTemplate(key: string) {
  return PROJECT_TEMPLATES.find((t) => t.key === key) ?? null;
}
