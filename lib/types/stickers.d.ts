import { UNI_KEY_SET } from './pack-model.ts';
export interface StickerItem {
    id: string;
    name: string;
    file: string;
    keys: string[];
}
export interface StickerManifest {
    schemaVersion: 1;
    keySet: typeof UNI_KEY_SET;
    id: string;
    name: string;
    version: string;
    displayMode: 'inline' | 'block';
    author: string;
    uuid: string;
    kind: 'sticker' | 'theme';
    items: StickerItem[];
    defaults: Record<string, string>;
}
/** 解析本地 UniEmoji 图片和候选关系；没有 keys 的图只保留预览。 */
export declare function parseStickerManifest(source: Record<string, unknown>, installed?: boolean): StickerManifest | undefined;
/** 在调用宿主完整解码前限制静态 WebP 画布大小。 */
export declare function webpSize(data: Buffer): {
    width: number;
    height: number;
} | undefined;
//# sourceMappingURL=stickers.d.ts.map