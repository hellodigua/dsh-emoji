import { EMOJIS } from './catalog.ts'
import { MAX_STICKER_COUNT, MAX_STICKER_DIMENSION, UNI_KEY_SET } from './pack-model.ts'

export interface StickerItem {
  id: string
  name: string
  file: string
  keys: string[]
}

export interface StickerManifest {
  schemaVersion: 1
  keySet: typeof UNI_KEY_SET
  id: string
  name: string
  version: string
  displayMode: 'inline' | 'block'
  author: string
  uuid: string
  kind: 'sticker' | 'theme'
  items: StickerItem[]
  defaults: Record<string, string>
}

const idPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/
const keys = new Set<string>(EMOJIS.map(emoji => emoji.key))

/** 只接收清单里的普通对象。 */
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 选用中文或英文名称，不把原始清单传入设置页面。 */
function label(value: unknown): string | undefined {
  if (!record(value)) return
  for (const name of [value['zh-CN'], value.en]) {
    if (typeof name === 'string' && name.trim() && name.length <= 80) return name.trim()
  }
}

/** 解析本地 UniEmoji 图片和候选关系；没有 keys 的图只保留预览。 */
export function parseStickerManifest(source: Record<string, unknown>, installed = false): StickerManifest | undefined {
  const { uuid, author, id, version, displayMode, items, defaults = {} } = source
  const name = label(installed ? { en: source.name } : source.name)
  const authorId = installed ? author : record(author) ? author.id : undefined
  if (!name || source.schemaVersion !== 1 || source.keySet !== UNI_KEY_SET
    || typeof uuid !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(uuid)
    || typeof authorId !== 'string' || !idPattern.test(authorId)
    || typeof id !== 'string' || !idPattern.test(id)
    || typeof version !== 'string' || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)
    || (displayMode !== 'block' && displayMode !== 'inline')
    || (source.kind !== 'sticker' && source.kind !== 'theme')
    || !Array.isArray(items) || !items.length || items.length > MAX_STICKER_COUNT || !record(defaults)) return
  const result: StickerItem[] = []
  const ids = new Set<string>()
  const files = new Set<string>()
  const covered = new Set<string>()
  for (const entry of items) {
    if (!record(entry)) return
    const { id, keys: mapped = [] } = entry
    const file = installed && typeof entry.file === 'string' ? 'images/' + entry.file : entry.file
    const name = label(installed ? { en: entry.name } : entry.name)
    if (!name || typeof id !== 'string' || !idPattern.test(id) || ids.has(id)
      || typeof file !== 'string' || !/^images\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}\.(?:png|webp)$/.test(file) || files.has(file)
      || !Array.isArray(mapped) || mapped.some(key => !keys.has(key)) || new Set(mapped).size !== mapped.length) return
    ids.add(id)
    files.add(file)
    for (const key of mapped) covered.add(key)
    result.push({ id, name, file: file.slice(7), keys: mapped })
  }
  if (source.kind === 'theme' && covered.size !== keys.size) return
  for (const [key, target] of Object.entries(defaults)) {
    if (!result.some(item => item.id === target && item.keys.includes(key))) return
  }
  return {
    schemaVersion: 1, keySet: UNI_KEY_SET, uuid, kind: source.kind, author: authorId, id, version, name, displayMode,
    items: result, defaults: defaults as Record<string, string>,
  }
}

/** 在调用宿主完整解码前限制静态 WebP 画布大小。 */
export function webpSize(data: Buffer): { width: number; height: number } | undefined {
  if (data.length < 30 || data.toString('ascii', 0, 4) !== 'RIFF'
    || data.readUInt32LE(4) + 8 !== data.length || data.toString('ascii', 8, 12) !== 'WEBP') return
  const type = data.toString('ascii', 12, 16)
  let width: number, height: number
  if (type === 'VP8X' && !(data[20] & 2)) {
    width = data.readUIntLE(24, 3) + 1
    height = data.readUIntLE(27, 3) + 1
  } else if (type === 'VP8L') {
    const bits = data.readUInt32LE(21)
    width = (bits & 0x3fff) + 1
    height = ((bits >>> 14) & 0x3fff) + 1
  } else if (type === 'VP8 ') {
    width = data.readUInt16LE(26) & 0x3fff
    height = data.readUInt16LE(28) & 0x3fff
  } else return
  if (width && height && width <= MAX_STICKER_DIMENSION && height <= MAX_STICKER_DIMENSION) return { width, height }
}
