# 副业工作台 —— 容器镜像（生产用）
#
# 三阶段：装全量依赖 → 构建 → 只留运行时依赖。
# 运行时镜像不含 tsx 等开发依赖，迁移走编译产物 server/src/cli/migrate.ts。
#
# 构建：  docker build -t workbench:1.0.0 .
# 运行：  docker compose up -d   （见 docker-compose.yml，连外部 PostgreSQL）
#
# 注意：镜像里默认 DATA_DIR=/data，附件、导出、备份、会话密钥都落在这里，必须挂卷。

# ---------- 依赖（含 devDependencies，构建需要 vite / tsc） ----------
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------- 构建 ----------
FROM deps AS build
COPY client ./client
COPY server ./server
COPY scripts ./scripts
RUN npm run build

# ---------- 运行时 ----------
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000 \
    DATA_DIR=/data

# curl 供 HEALTHCHECK 用
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

RUN mkdir -p /data/uploads /data/exports /data/backups && chown -R node:node /data /app
USER node

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD curl -fsS http://127.0.0.1:4000/healthz || exit 1

CMD ["node", "dist/server/src/index.js"]
