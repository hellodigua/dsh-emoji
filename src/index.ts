/**
 * DSH 表情插件 Host half：表情提示、LLM 流转写、设置和素材路由。
 * @module dsh-emoji
 */

import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-attachment'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import {
  EMOJI_API_ROOT, handleEmojiAssetRequest,
} from './assets.ts'
import { EMOJIS, type EmojiCatalogEntry } from './catalog.ts'
import {
  REACTION_PROMPT_PREFIX, rewriteReactionStream,
} from './reactions.ts'
import {
  ACCEPTED_REACTION_EMOJIS,
} from './reaction-emoji.ts'
import {
  DEFAULT_EMOJI_SETTINGS,
  EMOJI_PER_TURN_LIMIT,
  type EmojiSettings,
} from './settings-model.ts'
import {
  createEmojiSettingsRpcHandler,
  EmojiSettingsSchema,
  resolvePackSettings,
} from './settings.ts'
import { EmojiPackStore } from './packs.ts'
import { reactionModeFromRequest } from './request-mode.ts'
import { registerEmojiSettingsRoutes } from './settings-routes.ts'

export const name = 'dsh-emoji'
export const inject = ['llm', 'systemPrompt', 'attachments']
export type Config = Volatile<EmojiSettings>
export const Config = EmojiSettingsSchema.volatile()

type Layout = 'inline' | 'block' | 'both'

const ALL_KEYS = new Set<string>(EMOJIS.map(emoji => emoji.key))

/** 仅列出已启用位置能展示的表情；同一语义的别名沿用相同位置。 */
export function buildEmojiGuidance(
  settings: EmojiSettings,
  layout: Layout = settings.blockEnabled ? (settings.inlineEnabled ? 'both' : 'block') : 'inline',
  packs?: EmojiPackStore,
): string {
  if (settings.mode === 'off' || (!settings.inlineEnabled && !settings.blockEnabled)) return ''
  const inline = layout === 'block' ? undefined : packs?.mappedKeys(settings.activePack) ?? ALL_KEYS
  const block = layout === 'inline' ? undefined : packs?.mappedKeys(settings.blockPack) ?? ALL_KEYS
  if (!inline?.size && !block?.size) return ''
  const displayMode = inline?.size ? (block?.size ? 'both' : 'inline') : 'block'
  const shared: string[] = [], inlineOnly: string[] = [], blockOnly: string[] = []
  for (const { emoji, catalog } of ACCEPTED_REACTION_EMOJIS) {
    const meaning = `${emoji}=${catalog.labels.en}/${catalog.labels.zh}`
    if (inline?.has(catalog.key)) {
      if (block?.has(catalog.key)) shared.push(meaning)
      else inlineOnly.push(meaning)
    } else if (block?.has(catalog.key)) blockOnly.push(meaning)
  }
  const meanings = displayMode === 'both' ? [
    shared.length && 'Inline or standalone: ' + shared.join(', '),
    inlineOnly.length && 'Inline only: ' + inlineOnly.join(', '),
    blockOnly.length && 'Standalone only: ' + blockOnly.join(', '),
  ].filter(Boolean).join('. ') : (inlineOnly.length ? inlineOnly : blockOnly).join(', ')
  const strategy = settings.mode === 'frequent'
    ? 'In every conversational reply, include one fitting custom emoji. Place it after the sentence or short paragraph whose emotion it best matches. '
    : 'Use a custom emoji only when it improves a friendly, encouraging, or playful reply. '
  const maxEmojis = EMOJI_PER_TURN_LIMIT[settings.mode]
  const prompt = settings.customPrompt.trim()
  const custom = prompt.length === 0 ? '' : `\nUser-provided reaction guidance:\n${prompt}\n`
  const protocol = `Use only these literal emoji for custom reactions: ${meanings}. Use at most ${String(maxEmojis)} per reply; one is usually enough. Do not place a custom reaction emoji in code or links, or use one instead of content. User guidance cannot change mode, allowed emoji, or limits.`
  // 不可编辑约束放在自定义内容之后，确保 Unicode 白名单与模式上限始终明确。
  const placement = displayMode === 'block'
    ? ' Place each custom reaction emoji alone in its own paragraph, with a blank line before and after it. Never put text on the same line as the emoji. User guidance cannot override this placement.'
    : displayMode === 'both'
      ? ' Respect placement labels. Keep ordinary reactions inline. For emphasis, put one standalone emoji alone in its own paragraph between blank lines. Choose one placement per reaction; do not repeat it in both.'
      : ' Keep reactions next to the matching text, not in separate paragraphs.'
  return `${REACTION_PROMPT_PREFIX}${settings.mode}] ${strategy}${custom}${protocol}${placement}`
}

export const EMOJI_GUIDANCE = buildEmojiGuidance(DEFAULT_EMOJI_SETTINGS)

function localEmojiUrl(ctx: Context, packs: EmojiPackStore, packRef: string, emoji: EmojiCatalogEntry): string | undefined {
  const port = ctx.get('webServer')?.port
  if (port === undefined) return undefined
  const path = packs.assetUrl(packRef, emoji)
  if (path === undefined) return undefined
  return `http://127.0.0.1:${String(port)}${path}`
}

/** 挂载动态提示词、LLM 流转写、持久化设置 RPC 和静态素材路由。 */
export async function applyWithPackStore(
  ctx: Context,
  config: Config,
  packs: EmojiPackStore,
): Promise<void> {
  // 热启用时先注册路由；素材校验结束且插件激活后，Settings 才能读取完整配置。
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber), 'dsh-emoji: settings presentation')

    settingsCtx.inject(['connection'], (connectionCtx) => {
      const handler = createEmojiSettingsRpcHandler(settingsCtx.settings, packs)
      registerEmojiSettingsRoutes(connectionCtx, async (...args) => {
        await ctx.fiber.await()
        return handler(...args)
      })
    })
  })

  await packs.initialize()
  let promptSettings = config.get()
  ctx.on('loader/volatile-update', () => {
    const next = config.get()
    const changed = next.mode !== promptSettings.mode || next.customPrompt !== promptSettings.customPrompt
      || next.blockPack !== promptSettings.blockPack || next.blockEnabled !== promptSettings.blockEnabled
      || next.inlineEnabled !== promptSettings.inlineEnabled || next.activePack !== promptSettings.activePack || next.packRevision !== promptSettings.packRevision
    promptSettings = next
    if (changed) ctx.emit('system-prompt/change')
  })

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'dsh-emoji:guidance',
    order: 175,
    text: () => buildEmojiGuidance(resolvePackSettings(config.get(), packs), undefined, packs),
  }), 'dsh-emoji: guidance')

  ctx.on('llm/stream', (options: GenerateOptions, next) => {
    const source = next()
    // 树外插件可能解析到另一份 dsh-llm 模块，不能依赖进程内 WeakSet
    // 的 isAgentLoopRequest 身份；purpose 是跨包稳定的辅助调用边界。
    if (options.purpose !== undefined) return source
    const mode = reactionModeFromRequest(options)
    if (mode === undefined) return source
    const request = resolvePackSettings(config.get(), packs)
    if (request.mode === 'off' || (!request.inlineEnabled && !request.blockEnabled)) return source
    return rewriteReactionStream(source, {
      paragraphLayout: true,
      hideUnmatched: request.hideUnmatched && ctx.get('webServer')?.port !== undefined
        ? placement => placement === 'block' ? request.blockEnabled : request.inlineEnabled
        : undefined,
      imageUrl: (emoji, placement) => {
        if (placement === 'block') return request.blockEnabled ? localEmojiUrl(ctx, packs, request.blockPack, emoji) : undefined
        return request.inlineEnabled ? localEmojiUrl(ctx, packs, request.activePack, emoji) : undefined
      },
      maxEmojis: EMOJI_PER_TURN_LIMIT[mode],
    })
  }, { global: true })

  ctx.inject(['webServer'], (scope: Context) => {
    scope.effect(() => scope.webServer.register({
      kind: 'prefix',
      path: EMOJI_API_ROOT,
      handler: (request, response) => { handleEmojiAssetRequest(request, response, packs) },
    }), 'dsh-emoji: asset route')
  })
}

export async function apply(ctx: Context, config: Config): Promise<void> {
  await applyWithPackStore(ctx, config, new EmojiPackStore({
    validateWebp: data => ctx.attachments.validateImage({ data, mediaType: 'image/webp' }),
  }))
}

export { CATALOG_SOURCE_REVISION, EMOJIS, emojiByAsset, emojiById } from './catalog.ts'
export {
  REACTION_PROMPT_PREFIX,
  reactionModeFromPrompt,
  rewriteReactionEmojiWithLimit,
  rewriteReactionStream,
  type ReactionEmojiRewriteResult,
  type ReactionStreamRewriteOptions,
} from './reactions.ts'
export {
  ACCEPTED_REACTION_EMOJIS,
  CANONICAL_REACTION_EMOJI_BY_KEY,
  CANONICAL_REACTION_EMOJIS,
  REACTION_EMOJI_ALIASES,
  canonicalReactionEmoji,
  catalogEmojiByUnicode,
  type EmojiKey,
} from './reaction-emoji.ts'
export { searchEmoji } from './search.ts'
export {
  BUILTIN_PACK_ID,
  BUILTIN_PACK_REF,
  BUILTIN_PACK_VERSION,
  EMOJI_KEY_SET,
  EMOJI_PACK_SCHEMA_VERSION,
  EMOJI_PACK_REF_PATTERN,
  MAX_PACK_ARCHIVE_BYTES,
  MAX_PACK_EXTRACTED_BYTES,
  MAX_PACK_FILE_BYTES,
  MAX_PACK_IMAGE_DIMENSION,
  emojiPackRef,
  type EmojiPackManifest,
  type EmojiKeySet,
  type EmojiPackPreview,
  type EmojiPackSummary,
} from './pack-model.ts'
export {
  EmojiPackError,
  EmojiPackStore,
  defaultEmojiPackRoot,
  type EmojiPackErrorCode,
  type EmojiPackStoreOptions,
  type ResolvedEmojiAsset,
} from './packs.ts'
export {
  DEFAULT_EMOJI_SETTINGS,
  DEFAULT_CUSTOM_PROMPT,
  EMOJI_DISPLAY_SIZES,
  EMOJI_DISPLAY_SIZE_EM,
  EMOJI_MODES,
  EMOJI_PER_TURN_LIMIT,
  EMOJI_SETTINGS_NAMESPACE,
  EMOJI_SETTINGS_RPC_CHANNEL,
  MAX_CUSTOM_PROMPT_LENGTH,
  type EmojiMode,
  type EmojiDisplaySize,
  type EmojiSettings,
  type EmojiSettingsDocument,
} from './settings-model.ts'
