import { Sequelize, DataTypes, ModelStatic } from 'sequelize';
import { config } from '../config';

export const sequelize = new Sequelize(config.db.database, config.db.username, config.db.password, {
  host: config.db.host,
  port: config.db.port,
  dialect: config.db.dialect,
  logging: config.db.logging ? (msg) => console.log(msg) : false,
  define: {
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  },
  pool: { max: 10, min: 0, idle: 10000 },
});

const jsonDefault = () => DataTypes.JSONB;

export const User = sequelize.define(
  'user',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    email: { type: DataTypes.TEXT, allowNull: false },
    name: { type: DataTypes.TEXT, allowNull: false },
    passwordHash: { type: DataTypes.TEXT, allowNull: false },
    timezone: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'Asia/Shanghai' },
    weekStart: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    locale: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'zh-CN' },
    aiTokenHash: { type: DataTypes.TEXT },
    aiTokenCreatedAt: { type: DataTypes.DATE },
    aiTokenLastUsedAt: { type: DataTypes.DATE },
    notificationPrefs: { type: jsonDefault(), allowNull: false, defaultValue: {} },
  },
  { tableName: 'users' }
);

export const Area = sequelize.define(
  'area',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.TEXT, allowNull: false },
  },
  { tableName: 'areas' }
);

export const Project = sequelize.define(
  'project',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    areaId: { type: DataTypes.INTEGER },
    name: { type: DataTypes.TEXT, allowNull: false },
    description: { type: DataTypes.TEXT },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'not_started' },
    isMaintenance: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    nextStepText: { type: DataTypes.TEXT },
    nextTaskUid: { type: DataTypes.TEXT },
    wipLimit: { type: DataTypes.INTEGER },
    pinToSidebar: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    pinOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    color: { type: DataTypes.TEXT },
    startDateAt: { type: DataTypes.DATE },
    dueDateAt: { type: DataTypes.DATE },
    lastReviewAt: { type: DataTypes.DATE },
    nextReviewAt: { type: DataTypes.DATE },
    reviewCadenceDays: { type: DataTypes.INTEGER },
    templateKey: { type: DataTypes.TEXT },
    riskNote: { type: DataTypes.TEXT },
    archivedAt: { type: DataTypes.DATE },
    revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    deletedAt: { type: DataTypes.DATE },
    legacyId: { type: DataTypes.TEXT },
  },
  { tableName: 'projects' }
);

export const Task = sequelize.define(
  'task',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    projectId: { type: DataTypes.INTEGER },
    parentUid: { type: DataTypes.TEXT },
    isChecklistItem: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    name: { type: DataTypes.TEXT, allowNull: false },
    note: { type: DataTypes.TEXT },
    status: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    priority: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    tags: { type: jsonDefault(), allowNull: false, defaultValue: [] },
    startDate: { type: DataTypes.DATE },
    startHasTime: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    dueDate: { type: DataTypes.DATE },
    dueHasTime: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    deferUntil: { type: DataTypes.DATE },
    reminderAt: { type: DataTypes.DATE },
    reminderOffset: { type: DataTypes.TEXT },
    reminderSentAt: { type: DataTypes.DATE },
    estimatedMinutes: { type: DataTypes.INTEGER },
    recurrenceType: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'none' },
    recurrenceInterval: { type: DataTypes.INTEGER },
    recurrenceEndDate: { type: DataTypes.DATE },
    recurrenceEndCount: { type: DataTypes.INTEGER },
    recurrenceWeekday: { type: DataTypes.INTEGER },
    recurrenceWeekdays: { type: DataTypes.TEXT },
    recurrenceMonthDay: { type: DataTypes.INTEGER },
    recurrenceWeekOfMonth: { type: DataTypes.INTEGER },
    completionBased: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    seriesUid: { type: DataTypes.TEXT },
    seriesTimezone: { type: DataTypes.TEXT },
    seriesAnchor: { type: DataTypes.DATEONLY },
    deliveryAt: { type: DataTypes.DATE },
    completedAt: { type: DataTypes.DATE },
    cancelledAt: { type: DataTypes.DATE },
    archivedAt: { type: DataTypes.DATE },
    deletedAt: { type: DataTypes.DATE },
    sourceInboxUid: { type: DataTypes.TEXT },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    legacyId: { type: DataTypes.TEXT },
  },
  { tableName: 'tasks' }
);

export const TaskOccurrence = sequelize.define(
  'task_occurrence',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    taskUid: { type: DataTypes.TEXT, allowNull: false },
    occurrenceKey: { type: DataTypes.TEXT, allowNull: false },
    plannedFor: { type: DataTypes.DATE },
    completedAt: { type: DataTypes.DATE },
    skippedAt: { type: DataTypes.DATE },
    exception: { type: jsonDefault() },
  },
  { tableName: 'task_occurrences', updatedAt: false }
);

export const InboxItem = sequelize.define(
  'inbox_item',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    title: { type: DataTypes.TEXT },
    content: { type: DataTypes.TEXT },
    link: { type: DataTypes.TEXT },
    attachments: { type: jsonDefault(), allowNull: false, defaultValue: [] },
    tags: { type: jsonDefault(), allowNull: false, defaultValue: [] },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'inbox' },
    pinned: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    convertedType: { type: DataTypes.TEXT },
    convertedUid: { type: DataTypes.TEXT },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    legacyId: { type: DataTypes.TEXT },
  },
  { tableName: 'inbox_items' }
);

export const OriginLink = sequelize.define(
  'origin_link',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    sourceType: { type: DataTypes.TEXT, allowNull: false },
    sourceUid: { type: DataTypes.TEXT, allowNull: false },
    targetType: { type: DataTypes.TEXT, allowNull: false },
    targetUid: { type: DataTypes.TEXT, allowNull: false },
  },
  { tableName: 'origin_links', updatedAt: false }
);

export const Note = sequelize.define(
  'note',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    projectId: { type: DataTypes.INTEGER },
    title: { type: DataTypes.TEXT, allowNull: false },
    bodyMarkdown: { type: DataTypes.TEXT, allowNull: false, defaultValue: '', field: 'body_md' },
    noteType: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'note' },
    groupName: { type: DataTypes.TEXT },
    groupOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    currentRevision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    sourceRefs: { type: jsonDefault(), allowNull: false, defaultValue: [] },
    templateKey: { type: DataTypes.TEXT },
    revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    deletedAt: { type: DataTypes.DATE },
    legacyId: { type: DataTypes.TEXT },
  },
  { tableName: 'notes' }
);

export const NoteRevision = sequelize.define(
  'note_revision',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    noteUid: { type: DataTypes.TEXT, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    revision: { type: DataTypes.INTEGER, allowNull: false },
    title: { type: DataTypes.TEXT, allowNull: false },
    bodyMarkdown: { type: DataTypes.TEXT, allowNull: false, field: 'body_md' },
    source: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'manual' },
    draftUid: { type: DataTypes.TEXT },
  },
  { tableName: 'note_revisions', updatedAt: false }
);

export const Resource = sequelize.define(
  'resource',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    ownerType: { type: DataTypes.TEXT, allowNull: false },
    ownerUid: { type: DataTypes.TEXT, allowNull: false },
    kind: { type: DataTypes.TEXT, allowNull: false },
    url: { type: DataTypes.TEXT },
    filename: { type: DataTypes.TEXT },
    storedName: { type: DataTypes.TEXT },
    size: { type: DataTypes.INTEGER },
    mime: { type: DataTypes.TEXT },
  },
  { tableName: 'resources', updatedAt: false }
);

export const CalendarEvent = sequelize.define(
  'calendar_event',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    projectId: { type: DataTypes.INTEGER },
    title: { type: DataTypes.TEXT, allowNull: false },
    description: { type: DataTypes.TEXT },
    location: { type: DataTypes.TEXT },
    startAt: { type: DataTypes.DATE, allowNull: false },
    endAt: { type: DataTypes.DATE },
    allDay: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    timezone: { type: DataTypes.TEXT },
    source: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'local' },
    feedId: { type: DataTypes.INTEGER },
    externalUid: { type: DataTypes.TEXT },
    recurrenceType: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'none' },
    recurrenceInterval: { type: DataTypes.INTEGER },
    recurrenceEndDate: { type: DataTypes.DATE },
    recurrenceWeekdays: { type: DataTypes.TEXT },
    recurrenceMonthDay: { type: DataTypes.INTEGER },
    seriesUid: { type: DataTypes.TEXT },
    legacyId: { type: DataTypes.TEXT },
    reminderAt: { type: DataTypes.DATE },
    reminderOffset: { type: DataTypes.TEXT },
    revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    deletedAt: { type: DataTypes.DATE },
  },
  { tableName: 'calendar_events' }
);

export const EventException = sequelize.define(
  'event_exception',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    seriesUid: { type: DataTypes.TEXT, allowNull: false },
    occurrenceKey: { type: DataTypes.TEXT, allowNull: false },
    action: { type: DataTypes.TEXT, allowNull: false },
    payload: { type: jsonDefault() },
  },
  { tableName: 'calendar_events_exceptions', updatedAt: false }
);

export const CalendarFeed = sequelize.define(
  'calendar_feed',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.TEXT, allowNull: false },
    url: { type: DataTypes.TEXT, allowNull: false },
    color: { type: DataTypes.TEXT, allowNull: false, defaultValue: '#6366f1' },
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    lastStatus: { type: DataTypes.TEXT },
    lastError: { type: DataTypes.TEXT },
    lastFetchedAt: { type: DataTypes.DATE },
    cachedEvents: { type: jsonDefault(), allowNull: false, defaultValue: [] },
  },
  { tableName: 'calendar_feeds' }
);

export const PushSubscription = sequelize.define(
  'push_subscription',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    deviceLabel: { type: DataTypes.TEXT },
    endpoint: { type: DataTypes.TEXT, allowNull: false },
    keys: { type: jsonDefault(), allowNull: false, defaultValue: {} },
    userAgent: { type: DataTypes.TEXT },
    lastSeenAt: { type: DataTypes.DATE },
  },
  { tableName: 'push_subscriptions' }
);

export const ReminderDelivery = sequelize.define(
  'reminder_delivery',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    subjectType: { type: DataTypes.TEXT, allowNull: false },
    subjectUid: { type: DataTypes.TEXT, allowNull: false },
    occurrenceKey: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'single' },
    fireAt: { type: DataTypes.DATE, allowNull: false },
    title: { type: DataTypes.TEXT, allowNull: false },
    body: { type: DataTypes.TEXT },
    state: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'pending' },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lastError: { type: DataTypes.TEXT },
    sentAt: { type: DataTypes.DATE },
    subscriptionUid: { type: DataTypes.TEXT },
    businessKey: { type: DataTypes.TEXT, allowNull: false },
  },
  { tableName: 'reminder_deliveries' }
);

export const AiDraft = sequelize.define(
  'ai_draft',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    projectId: { type: DataTypes.INTEGER },
    projectUid: { type: DataTypes.TEXT },
    kind: { type: DataTypes.TEXT, allowNull: false },
    title: { type: DataTypes.TEXT },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'received' },
    baseRevision: { type: DataTypes.INTEGER },
    schemaVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    sourceRefs: { type: jsonDefault(), allowNull: false, defaultValue: [] },
    proposals: { type: jsonDefault(), allowNull: false, defaultValue: [] },
    payloadHash: { type: DataTypes.TEXT, allowNull: false },
    selectedKeys: { type: jsonDefault() },
    appliedResult: { type: jsonDefault() },
    appliedAt: { type: DataTypes.DATE },
  },
  { tableName: 'ai_drafts' }
);

export const ChangeLog = sequelize.define(
  'change_log',
  {
    seq: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    entityType: { type: DataTypes.TEXT, allowNull: false },
    entityUid: { type: DataTypes.TEXT, allowNull: false },
    op: { type: DataTypes.TEXT, allowNull: false },
    revision: { type: DataTypes.INTEGER },
    payload: { type: jsonDefault() },
    actor: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'user' },
  },
  { tableName: 'change_log', updatedAt: false }
);

export const MutationReceipt = sequelize.define(
  'mutation_receipt',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    mutationId: { type: DataTypes.TEXT, allowNull: false },
    requestHash: { type: DataTypes.TEXT, allowNull: false },
    response: { type: jsonDefault(), allowNull: false },
  },
  { tableName: 'mutation_receipts', updatedAt: false }
);

export const ImportJob = sequelize.define(
  'import_job',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    kind: { type: DataTypes.TEXT, allowNull: false },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'previewed' },
    targetProjectUid: { type: DataTypes.TEXT },
    payload: { type: jsonDefault(), allowNull: false, defaultValue: {} },
    preview: { type: jsonDefault() },
    report: { type: jsonDefault() },
    appliedAt: { type: DataTypes.DATE },
  },
  { tableName: 'import_jobs' }
);

export const ExportJob = sequelize.define(
  'export_job',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    uid: { type: DataTypes.TEXT, allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    kind: { type: DataTypes.TEXT, allowNull: false },
    params: { type: jsonDefault(), allowNull: false, defaultValue: {} },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'pending' },
    filePath: { type: DataTypes.TEXT },
    filename: { type: DataTypes.TEXT },
    error: { type: DataTypes.TEXT },
    completedAt: { type: DataTypes.DATE },
  },
  { tableName: 'export_jobs', updatedAt: false }
);

export const models = {
  User,
  Area,
  Project,
  Task,
  TaskOccurrence,
  InboxItem,
  OriginLink,
  Note,
  NoteRevision,
  Resource,
  CalendarEvent,
  EventException,
  CalendarFeed,
  PushSubscription,
  ReminderDelivery,
  AiDraft,
  ChangeLog,
  MutationReceipt,
  ImportJob,
  ExportJob,
} satisfies Record<string, ModelStatic<any>>;
