/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 渠道配置的公共 API 源，安装版构建时注入 */
  readonly VITE_BIRDTOO_API_BASE?: string;
  /** prod / test，写进产物清单便于核对 */
  readonly VITE_BIRDTOO_CHANNEL?: string;
  /** 本次构建标识（提交号 + 时间） */
  readonly VITE_BIRDTOO_BUILD_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
