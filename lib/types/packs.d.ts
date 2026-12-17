/** 用户表情包的校验、不可变安装、软移除和运行时查询。 */
import { type EmojiCatalogEntry } from './catalog.ts';
import { type EmojiPackSummary } from './pack-model.ts';
export type EmojiPackErrorCode = 'pack-invalid' | 'pack-too-large' | 'pack-conflict' | 'pack-not-found' | 'pack-active' | 'pack-write-failed';
export declare class EmojiPackError extends Error {
    readonly code: EmojiPackErrorCode;
    constructor(code: EmojiPackErrorCode, message: string);
}
export interface ResolvedEmojiAsset {
    filePath: string;
    mime: 'image/png' | 'image/webp';
}
export interface EmojiPackStoreOptions {
    root?: string;
    builtinRoot?: string;
    validateWebp?: (data: Uint8Array) => Promise<void>;
}
export declare function defaultEmojiPackRoot(): string;
/** 默认内置包与 `$DSH_HOME/emoji-packs` 用户包的内存索引。 */
export declare class EmojiPackStore {
    readonly root: string;
    private readonly builtinRoot;
    private readonly packs;
    private readonly validateWebp?;
    constructor(options?: EmojiPackStoreOptions);
    initialize(): Promise<void>;
    list(): EmojiPackSummary[];
    has(ref: string): boolean;
    summaryByRef(ref: string): EmojiPackSummary | undefined;
    private summary;
    /** 查询槽位时不组装整套预览。 */
    displayMode(ref: string): 'inline' | 'block' | undefined;
    /** 按已校验的清单列出可用语义，不为提示词预选随机图片。 */
    mappedKeys(ref: string): ReadonlySet<string>;
    assetUrl(ref: string, emoji: EmojiCatalogEntry): string | undefined;
    private assetPath;
    resolveAsset(id: string, version: string, file: string): ResolvedEmojiAsset | undefined;
    /** 兼容 v0.1 已持久化到历史消息中的 `/deepseek/ds_XX.png` URL。 */
    resolveLegacyAsset(platform: string, file: string): ResolvedEmojiAsset | undefined;
    installArchive(archive: Uint8Array): Promise<EmojiPackSummary>;
    installBase64(value: unknown): Promise<EmojiPackSummary>;
    /**
     * 从选择列表移除用户包，但保留不可变素材文件，保证已有消息中的 URL 可继续回放。
     */
    remove(ref: string, ...activeRefs: string[]): Promise<void>;
}
//# sourceMappingURL=packs.d.ts.map