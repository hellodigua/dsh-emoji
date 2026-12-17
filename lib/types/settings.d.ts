/** Host 侧设置 schema、持久化快照和插件自有 RPC。 */
import type { ConnectionRpcHandler } from '@deepseek-ai/dsh-client-connection';
import { type SettingsNamespace, type SettingsForms } from '@deepseek-ai/dsh-settings';
import z from '@deepseek-ai/schemastery';
import { type EmojiSettings, type EmojiSettingsDocument } from './settings-model.ts';
import { EmojiPackStore } from './packs.ts';
export declare const EMOJI_SETTINGS_NS: SettingsNamespace;
export type EmojiSettingsStore = Pick<SettingsForms, 'describe' | 'replace' | 'writable'>;
/** JSON-only handler behind Connection's authenticated Fetch routes. */
export type EmojiSettingsRpcHandler = (endpoint: string, payload: unknown, signal: AbortSignal) => ReturnType<ConnectionRpcHandler>;
/** Loader 配置与 Settings 服务共用同一份运行时校验。 */
export declare const EmojiSettingsSchema: z<EmojiSettings>;
/** 将单包配置按展示方式归位；丢失独立包时关闭该槽，避免借用行内图。 */
export declare function resolvePackSettings(value: EmojiSettings, packs: EmojiPackStore): EmojiSettings;
/** 读取当前有效值与并发写 revision，供插件设置页使用。 */
export declare function describeEmojiSettings(settings: EmojiSettingsStore, packs?: EmojiPackStore): EmojiSettingsDocument;
/**
 * 构造插件自有设置 RPC。它只暴露 dsh-emoji 命名空间，不借用或放宽
 * DSH core 的通用设置白名单；物理通道由 Connection 执行来源检查和认证。
 */
export declare function createEmojiSettingsRpcHandler(settings: EmojiSettingsStore, packs?: EmojiPackStore, onCommitted?: (value: EmojiSettings) => void): EmojiSettingsRpcHandler;
//# sourceMappingURL=settings.d.ts.map