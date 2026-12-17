import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { EMOJIS, type EmojiCatalogEntry } from './catalog.ts'
import {
  ACCEPTED_REACTION_EMOJIS,
  canonicalReactionEmoji,
  catalogEmojiByUnicode,
} from './reaction-emoji.ts'
import type { EmojiMode } from './settings-model.ts'

/** System prompt 内用于把一次请求绑定到确定频率策略的稳定前缀。 */
export const REACTION_PROMPT_PREFIX = '[dsh-inline-reaction:mode='

interface ReactionRewriteState {
  count: number
  readonly limit: number
  hasMeaningfulTextSinceEmoji: boolean
}

/** 带数量上限的受控 Unicode 表情转写结果。 */
export interface ReactionEmojiRewriteResult {
  readonly text: string
  readonly emojiCount: number
}

/** LLM 流转写所需的当前策略与素材 URL 解析器。 */
export interface ReactionStreamRewriteOptions {
  readonly imageUrl: (emoji: EmojiCatalogEntry, placement: 'inline' | 'block') => string | undefined
  readonly paragraphLayout?: boolean
  readonly hideUnmatched?: (placement: 'inline' | 'block') => boolean
  readonly maxEmojis?: number
}

const emojiByAssetFile = new Map<string, EmojiCatalogEntry>(
  EMOJIS.flatMap(emoji => [[`${emoji.key}.png`, emoji] as const, [emoji.file, emoji] as const]),
)
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const meaningfulTextPattern = /[\p{L}\p{N}]/u

function noteMeaningfulText(state: ReactionRewriteState, text: string): void {
  if (meaningfulTextPattern.test(text)) state.hasMeaningfulTextSinceEmoji = true
}

interface DirectEmojiImage {
  readonly end: number
  readonly emoji?: EmojiCatalogEntry
}

/** 识别模型从上下文模仿并直接拼出的本插件 Markdown 图片。 */
function directEmojiImageAt(text: string, index: number): DirectEmojiImage | undefined {
  if (!text.startsWith('![', index)) return undefined
  const destinationStart = text.indexOf('](', index + 2)
  if (destinationStart === -1) return undefined
  const imageEnd = text.indexOf(')', destinationStart + 2)
  if (imageEnd === -1) return undefined

  const rawDestination = text.slice(destinationStart + 2, imageEnd).trim()
  const destination = rawDestination.startsWith('<') && rawDestination.endsWith('>')
    ? rawDestination.slice(1, -1)
    : rawDestination
  let url: URL
  try {
    url = new URL(destination, 'http://localhost')
  } catch {
    return undefined
  }
  if (!url.pathname.startsWith('/api/dsh-emoji/assets/')) return undefined

  const encodedFile = url.pathname.split('/').at(-1)
  if (encodedFile === undefined) return { end: imageEnd + 1 }
  let file: string
  try {
    file = decodeURIComponent(encodedFile)
  } catch {
    return { end: imageEnd + 1 }
  }
  const emoji = catalogEmojiByUnicode(text.slice(index + 2, destinationStart))
    ?? emojiByAssetFile.get(file)
    ?? emojiByAssetFile.get(file.replaceAll('_', '-'))
  return { end: imageEnd + 1, emoji }
}

/** 只把顶层独占一段的单个表情交给大图槽；列表、引用和同段换行仍用行内。 */
function standaloneReactions(text: string, root: MarkdownNode, streaming: boolean): { positions: Set<number>; pending?: number } {
  const positions = new Set<number>()
  for (const paragraph of root.children ?? []) {
    const start = paragraph.position?.start.offset
    const end = paragraph.position?.end.offset
    if (paragraph.type !== 'paragraph' || start === undefined || end === undefined) continue
    const raw = text.slice(start, end).trimEnd()
    const direct = directEmojiImageAt(raw, 0)
    if (!catalogEmojiByUnicode(raw) && !(direct?.emoji && direct.end === raw.length)) continue
    if (streaming && !text.slice(end).trim()) {
      // 只有段末空行已完整收到，才可在 block-end 之前提交大图。
      if (!/(?:\r?\n)[ \t]*\r?\n/u.test(text.slice(end))) return { positions, pending: start }
    }
    positions.add(start)
  }
  return { positions }
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) slashes += 1
  return slashes % 2 === 1
}

interface MarkdownNode {
  readonly type: string
  readonly position?: {
    readonly start: { readonly offset?: number }
    readonly end: { readonly offset?: number }
  }
  readonly children?: readonly MarkdownNode[]
}

interface ProtectedRange {
  readonly start: number
  readonly end: number
}

const protectedMarkdownTypes = new Set([
  'code',
  'definition',
  'html',
  'imageReference',
  'inlineCode',
  'link',
  'linkReference',
])

/** 使用 CommonMark AST 的真实节点边界，避免把普通方括号或段落缩进误判为链接/代码。 */
function markdownProtectedRanges(text: string, root: MarkdownNode = fromMarkdown(text)): ProtectedRange[] {
  const ranges: ProtectedRange[] = []
  const visit = (node: MarkdownNode): void => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    const isExternalImage = node.type === 'image'
      && start !== undefined
      && directEmojiImageAt(text, start) === undefined
    if ((protectedMarkdownTypes.has(node.type) || isExternalImage)
      && start !== undefined
      && end !== undefined) {
      ranges.push({ start, end })
      return
    }
    for (const child of node.children ?? []) visit(child)
  }
  visit(root)
  ranges.sort((left, right) => left.start - right.start || left.end - right.end)

  const merged: ProtectedRange[] = []
  for (const range of ranges) {
    const previous = merged.at(-1)
    if (previous === undefined || range.start > previous.end) {
      merged.push(range)
      continue
    }
    if (range.end > previous.end) {
      merged[merged.length - 1] = { start: previous.start, end: range.end }
    }
  }
  return merged
}

/** CommonMark 不识别裸 URL；这里只补足 HTTP(S) 的不可转写范围。 */
function rawUrlEndAt(text: string, index: number): number | undefined {
  const prefix = text.slice(index, index + 8).toLowerCase()
  if (!prefix.startsWith('http://') && !prefix.startsWith('https://')) return undefined
  let end = index
  while (end < text.length && !/[\s<>]/u.test(text[end] ?? '')) end += 1
  return end
}

function graphemesByStart(text: string): ReadonlyMap<number, string> {
  return new Map([...graphemeSegmenter.segment(text)].map(part => [part.index, part.segment]))
}

function rewritePlainText(
  text: string,
  state: ReactionRewriteState,
  options: ReactionStreamRewriteOptions,
  protectedRanges: readonly ProtectedRange[],
  standalone?: ReadonlySet<number>,
  cache?: Map<string, string | undefined>,
): string {
  let output = ''
  let rangeIndex = 0
  let removedInlineEmoji = false
  const graphemes = graphemesByStart(text)
  for (let index = 0; index < text.length;) {
    while ((protectedRanges[rangeIndex]?.end ?? Number.POSITIVE_INFINITY) <= index) rangeIndex += 1
    const protectedRange = protectedRanges[rangeIndex]
    if (protectedRange?.start === index) {
      const protectedText = text.slice(protectedRange.start, protectedRange.end)
      output += protectedText
      noteMeaningfulText(state, protectedText)
      removedInlineEmoji = false
      index = protectedRange.end
      continue
    }

    const directImage = isEscaped(text, index) ? undefined : directEmojiImageAt(text, index)
    const rawUrlEnd = isEscaped(text, index) ? undefined : rawUrlEndAt(text, index)
    if (rawUrlEnd !== undefined) {
      const rawUrl = text.slice(index, rawUrlEnd)
      output += rawUrl
      noteMeaningfulText(state, rawUrl)
      removedInlineEmoji = false
      index = rawUrlEnd
      continue
    }

    // 完整字素匹配，避免拆开肤色、变体和 ZWJ 序列。
    const grapheme = graphemes.get(index) ?? text[index] ?? ''
    const emoji = directImage ? directImage.emoji : isEscaped(text, index) ? undefined : catalogEmojiByUnicode(grapheme)
    if (emoji || directImage) {
      const placement = standalone?.has(index) ? 'block' : 'inline'
      const allowed = state.count < state.limit && (standalone !== undefined || state.hasMeaningfulTextSinceEmoji)
      let url: string | undefined
      if (emoji && allowed) {
        const key = `${index}:${placement}:${emoji.key}`
        if (!cache || !cache.has(key)) {
          url = options.imageUrl(emoji, placement)
          cache?.set(key, url)
        } else url = cache.get(key)
      }
      const next = directImage?.end ?? index + grapheme.length
      if (emoji && url) {
        state.count += 1
        state.hasMeaningfulTextSinceEmoji = false
        output += `![${canonicalReactionEmoji(emoji)}](${url})`
        removedInlineEmoji = false
      } else if (emoji && allowed && options.hideUnmatched?.(placement)) {
        const rest = text.slice(next)
        if (placement === 'block') {
          // 去掉这一段的缩进和分隔空行，保留下一段（包括代码块）的缩进。
          output = output.replace(/[ \t]+$/u, '')
          index = next + (/^(?:[ \t]*\r?\n)+/u.exec(rest)?.[0].length ?? 0)
          if (!text.slice(index).trim()) {
            output = output.trimEnd()
            index = text.length
          }
        } else {
          if (!rest || /^[\s.,!?;:，。！？；：]/u.test(rest)) output = output.replace(/[ \t]+$/u, '')
          index = next
          if (!output || output.endsWith('\n')) index += /^[ \t]+/u.exec(rest)?.[0].length ?? 0
        }
        continue
      } else if (emoji && standalone) {
        output += directImage ? canonicalReactionEmoji(emoji) : grapheme
        removedInlineEmoji = false
      } else {
        output = output.replace(/[ \t]+$/u, '')
        removedInlineEmoji = true
      }
      index = next
      continue
    }

    if (removedInlineEmoji && /[ \t]/u.test(grapheme)) {
      if (output.length === 0 || /\s$/u.test(output) || !state.hasMeaningfulTextSinceEmoji) {
        index += grapheme.length
        continue
      }
    }
    output += grapheme
    noteMeaningfulText(state, grapheme)
    removedInlineEmoji = false
    index += grapheme.length
  }
  return output
}

function cloneRewriteState(state: ReactionRewriteState): ReactionRewriteState {
  return {
    count: state.count,
    limit: state.limit,
    hasMeaningfulTextSinceEmoji: state.hasMeaningfulTextSinceEmoji,
  }
}

interface RewrittenTextWithState {
  readonly text: string
  readonly state: ReactionRewriteState
}

function rewriteTextFromState(
  text: string,
  initialState: ReactionRewriteState,
  options: ReactionStreamRewriteOptions,
  cache: Map<string, string | undefined>,
  streaming = false,
): RewrittenTextWithState {
  const state = cloneRewriteState(initialState)
  const root = fromMarkdown(text)
  const ranges = markdownProtectedRanges(text, root)
  const paragraphs = options.paragraphLayout ? standaloneReactions(text, root, streaming) : undefined
  const end = streaming ? Math.min(stableReactionPrefixEnd(text, ranges), paragraphs?.pending ?? text.length) : text.length
  const stable = text.slice(0, end)
  const protectedRanges = end === text.length ? ranges : markdownProtectedRanges(stable)
  const rewritten = rewritePlainText(stable, state, options, protectedRanges, paragraphs?.positions, cache)
  // 缺图段落可能连同前面的空行一起消失，增量流先保留待决空白。
  return { text: streaming && options.hideUnmatched ? rewritten.trimEnd() : rewritten, state }
}

function rangeContaining(
  ranges: readonly ProtectedRange[],
  index: number,
): ProtectedRange | undefined {
  return ranges.find(range => range.start <= index && index < range.end)
}

function directEmojiImageRanges(text: string): ProtectedRange[] {
  const ranges: ProtectedRange[] = []
  for (let index = 0; index < text.length;) {
    const directImage = isEscaped(text, index) ? undefined : directEmojiImageAt(text, index)
    if (directImage === undefined) {
      index += 1
      continue
    }
    ranges.push({ start: index, end: directImage.end })
    index = directImage.end
  }
  return ranges
}

function rawUrlRanges(text: string): ProtectedRange[] {
  const ranges: ProtectedRange[] = []
  for (let index = 0; index < text.length;) {
    const end = isEscaped(text, index) ? undefined : rawUrlEndAt(text, index)
    if (end === undefined) {
      index += 1
      continue
    }
    ranges.push({ start: index, end })
    index = end
  }
  return ranges
}

function isPotentialReactionEmoji(grapheme: string): boolean {
  return ACCEPTED_REACTION_EMOJIS.some(({ emoji }) => emoji.startsWith(grapheme))
}

function canOpenMarkdownAngle(text: string, index: number): boolean {
  return /[A-Za-z!/?]/u.test(text[index + 1] ?? '')
}

/**
 * 方括号中的表情到达时，闭合符可能已经位于同一个或后续 delta 中。
 * 只有闭合后仍可能立即形成链接、引用或定义时才继续暂存；普通正文后缀
 * 已经出现后，继续等待只会把整段回复无意义地扣到 block-end。
 */
function squareContainerRemainsUnsettled(
  text: string,
  index: number,
  initialDepth: number,
  settledRanges: readonly ProtectedRange[],
): boolean {
  let depth = initialDepth
  for (let cursor = index; cursor < text.length; cursor += 1) {
    const settled = rangeContaining(settledRanges, cursor)
    if (settled !== undefined) {
      cursor = settled.end - 1
      continue
    }
    if (isEscaped(text, cursor)) continue

    const character = text[cursor]
    if (character === '[') {
      depth += 1
      continue
    }
    if (character !== ']') continue

    depth -= 1
    if (depth > 0) continue
    const next = text[cursor + 1]
    return next === undefined || next === '(' || next === '[' || next === ':'
  }
  return true
}

/**
 * 判断一个当前看似普通文本的表情，是否仍可能被后续字符包进 Markdown 容器。
 * 已经完整解析的代码、链接、图片和裸 URL 会由调用方先排除；这里只保守处理
 * 尚未闭合的方括号、反引号、HTML/自动链接尖括号与链接目标。
 */
function hasUnsettledMarkdownBefore(
  text: string,
  index: number,
  settledRanges: readonly ProtectedRange[],
): boolean {
  let squareDepth = 0
  let openBacktickRun: number | undefined
  let angleOpen = false
  let angleQuote: '"' | "'" | undefined
  let angleCanOpenQuote = false
  let linkDestinationDepth = 0
  let linkDestinationQuote: '"' | "'" | undefined
  let linkDestinationAngle = false
  let linkDestinationAtStart = false
  let linkDestinationCanOpenTitle = false
  let canOpenLinkDestination = false
  let cursor = 0
  while (cursor < index) {
    const settled = rangeContaining(settledRanges, cursor)
    if (settled !== undefined) {
      cursor = settled.end
      canOpenLinkDestination = false
      continue
    }

    if (isEscaped(text, cursor)) {
      cursor += 1
      canOpenLinkDestination = false
      continue
    }
    const character = text[cursor]

    if (linkDestinationDepth > 0) {
      if (linkDestinationAngle) {
        if (character === '>') linkDestinationAngle = false
      } else if (linkDestinationQuote !== undefined) {
        if (character === linkDestinationQuote) linkDestinationQuote = undefined
      } else if ((character === '"' || character === "'") && linkDestinationCanOpenTitle) {
        linkDestinationQuote = character
        linkDestinationCanOpenTitle = false
      } else if (character === '<' && linkDestinationDepth === 1 && linkDestinationAtStart) {
        linkDestinationAngle = true
        linkDestinationAtStart = false
        linkDestinationCanOpenTitle = false
      } else if (character === '(') {
        linkDestinationDepth += 1
        linkDestinationAtStart = false
        linkDestinationCanOpenTitle = false
      } else if (character === ')') {
        linkDestinationDepth -= 1
        linkDestinationAtStart = false
        linkDestinationCanOpenTitle = false
      } else if (/\s/u.test(character ?? '')) {
        linkDestinationCanOpenTitle = true
      } else {
        linkDestinationAtStart = false
        linkDestinationCanOpenTitle = false
      }
      cursor += 1
      continue
    }

    if (angleOpen) {
      if (angleQuote !== undefined) {
        if (character === angleQuote) angleQuote = undefined
      } else if ((character === '"' || character === "'") && angleCanOpenQuote) {
        angleQuote = character
        angleCanOpenQuote = false
      } else if (character === '=') {
        angleCanOpenQuote = true
      } else if (character === '>') {
        angleOpen = false
        angleCanOpenQuote = false
      } else if (!/\s/u.test(character ?? '')) {
        angleCanOpenQuote = false
      }
      cursor += 1
      canOpenLinkDestination = false
      continue
    }

    if (character === '`') {
      let end = cursor + 1
      while (text[end] === '`') end += 1
      const runLength = end - cursor
      if (openBacktickRun === undefined) openBacktickRun = runLength
      else if (openBacktickRun === runLength) openBacktickRun = undefined
      cursor = end
      canOpenLinkDestination = false
      continue
    }
    if (openBacktickRun !== undefined) {
      cursor += 1
      canOpenLinkDestination = false
      continue
    }

    if (character === '(' && canOpenLinkDestination) {
      linkDestinationDepth = 1
      linkDestinationAtStart = true
      linkDestinationCanOpenTitle = false
      canOpenLinkDestination = false
    } else if (character === '[') {
      squareDepth += 1
      canOpenLinkDestination = false
    } else if (character === ']' && squareDepth > 0) {
      squareDepth -= 1
      canOpenLinkDestination = squareDepth === 0
    } else if (character === '<') {
      angleOpen = canOpenMarkdownAngle(text, cursor)
      angleCanOpenQuote = false
      canOpenLinkDestination = false
    } else {
      canOpenLinkDestination = false
    }
    cursor += 1
  }

  const squareUnsettled = squareDepth > 0
    && squareContainerRemainsUnsettled(text, index, squareDepth, settledRanges)
  return squareUnsettled
    || openBacktickRun !== undefined
    || angleOpen
    || linkDestinationDepth > 0
}

function imageLabelEnd(text: string, imageStart: number): number | undefined {
  let depth = 1
  let openBacktickRun: number | undefined
  let angleOpen = false
  for (let cursor = imageStart + 2; cursor < text.length;) {
    if (isEscaped(text, cursor)) {
      cursor += 1
      continue
    }
    const character = text[cursor]
    if (character === '`' && !angleOpen) {
      let end = cursor + 1
      while (text[end] === '`') end += 1
      const runLength = end - cursor
      if (openBacktickRun === undefined) openBacktickRun = runLength
      else if (openBacktickRun === runLength) openBacktickRun = undefined
      cursor = end
      continue
    }
    if (openBacktickRun !== undefined) {
      cursor += 1
      continue
    }
    if (character === '<') angleOpen = true
    else if (character === '>' && angleOpen) angleOpen = false
    else if (!angleOpen && character === '[') depth += 1
    else if (!angleOpen && character === ']') {
      depth -= 1
      if (depth === 0) return cursor
    }
    cursor += 1
  }
  return undefined
}

/** 未闭合图片可能稍后变成本插件直链，必须从 `!` 起暂存，避免先渲染旧素材。 */
function incompleteImageStart(
  text: string,
  stableEnd: number,
  protectedRanges: readonly ProtectedRange[],
  directRanges: readonly ProtectedRange[],
): number | undefined {
  for (let index = 0; index < stableEnd; index += 1) {
    if (text[index] !== '!' || isEscaped(text, index)) continue
    const next = text[index + 1]
    if (next === undefined) return index
    if (next !== '[') continue
    if (rangeContaining(protectedRanges, index) !== undefined) continue
    const direct = directRanges.find(range => range.start === index)
    if (direct !== undefined) {
      if (direct.end > stableEnd) return index
      continue
    }

    const labelEnd = imageLabelEnd(text, index)
    if (labelEnd === undefined) return index
    const afterLabel = text[labelEnd + 1]
    if (afterLabel === undefined || afterLabel === '(') return index
  }
  return undefined
}

/**
 * 返回可以不可逆地追加到客户端的原文前缀。
 * 末尾可能继续吸收 VS、肤色或 ZWJ 的 grapheme，以及 Markdown 语境仍未决的
 * 受控表情都留在 Host；它们不会以原生 emoji 短暂出现在页面上。
 */
function stableReactionPrefixEnd(text: string, protectedRanges: readonly ProtectedRange[]): number {
  const graphemes = [...graphemeSegmenter.segment(text)]
  const last = graphemes.at(-1)
  if (last === undefined) return 0

  let stableEnd = text.length
  if (isPotentialReactionEmoji(last.segment)) stableEnd = last.index
  while (stableEnd > 0 && /[ \t]/u.test(text[stableEnd - 1] ?? '')) stableEnd -= 1
  if (stableEnd === 0) return 0

  const directRanges = directEmojiImageRanges(text)
  const urlRanges = rawUrlRanges(text)
  const settledRanges = [...protectedRanges, ...directRanges, ...urlRanges]
    .filter(range => range.end <= stableEnd)
    .sort((left, right) => left.start - right.start || left.end - right.end)

  const unsettledImage = incompleteImageStart(text, stableEnd, protectedRanges, directRanges)
  if (unsettledImage !== undefined) stableEnd = Math.min(stableEnd, unsettledImage)

  for (const part of graphemes) {
    if (part.index >= stableEnd) break
    if (catalogEmojiByUnicode(part.segment) === undefined || isEscaped(text, part.index)) continue

    const protectedRange = rangeContaining(protectedRanges, part.index)
    if (protectedRange !== undefined) {
      if (protectedRange.end > stableEnd) return part.index
      continue
    }
    const directRange = rangeContaining(directRanges, part.index)
    if (directRange !== undefined) {
      if (directRange.end > stableEnd) return part.index
      continue
    }
    if (rangeContaining(urlRanges, part.index) !== undefined) continue
    if (hasUnsettledMarkdownBefore(text, part.index, settledRanges)) return part.index
  }
  return stableEnd
}

/**
 * 只在 Markdown 普通文本中转写明确允许的 Unicode 表情，并收敛模型直出的本插件图片。
 * 未知 Unicode 表情和双冒号 `::key::` 文本保持原样，不做情绪推断或近似转换。
 */
export function rewriteReactionEmojiWithLimit(
  text: string,
  imageUrl: (emoji: EmojiCatalogEntry) => string,
  maxEmojis = 3,
  initialEmojiCount = 0,
): ReactionEmojiRewriteResult {
  const state: ReactionRewriteState = {
    count: Math.max(0, initialEmojiCount),
    limit: Math.max(0, maxEmojis),
    hasMeaningfulTextSinceEmoji: initialEmojiCount === 0,
  }
  const textWithEmoji = rewritePlainText(text, state, { imageUrl }, markdownProtectedRanges(text))
  return { text: textWithEmoji, emojiCount: state.count }
}

/** 从一次请求的 system prompt 中读取与该请求绑定的表情模式。 */
export function reactionModeFromPrompt(system: string | undefined): EmojiMode | undefined {
  if (system === undefined) return undefined
  const match = /\[dsh-inline-reaction:mode=(auto|frequent)\]/.exec(system)
  return match?.[1] as EmojiMode | undefined
}

interface StreamingTextBlock {
  readonly choices: Map<string, string | undefined>
  rawText: string
  emittedText: string
  readonly initialState: ReactionRewriteState
  diverged: boolean
}

/** 包装一次模型流，在安全边界内增量转写受控 Unicode 表情。 */
export async function* rewriteReactionStream(
  source: AsyncIterable<StreamChunk>,
  options: ReactionStreamRewriteOptions,
): AsyncIterable<StreamChunk> {
  const maxEmojis = options.maxEmojis ?? 3
  let state: ReactionRewriteState = {
    count: 0,
    limit: Math.max(0, maxEmojis),
    hasMeaningfulTextSinceEmoji: true,
  }
  const textBlocks = new Map<number, StreamingTextBlock>()

  const openTextBlock = (index: number): StreamingTextBlock => {
    let block = textBlocks.get(index)
    if (block !== undefined) return block
    block = {
      choices: new Map(),
      rawText: '',
      emittedText: '',
      initialState: cloneRewriteState(state),
      diverged: false,
    }
    textBlocks.set(index, block)
    return block
  }

  for await (const chunk of source) {
    if (chunk.type === 'block-start' && chunk.blockType === 'text') {
      openTextBlock(chunk.index)
      yield chunk
      continue
    }
    if (chunk.type === 'text-delta') {
      const block = openTextBlock(chunk.index)
      block.rawText += chunk.text
      if (block.diverged) continue

      const rewritten = rewriteTextFromState(block.rawText, block.initialState, options, block.choices, true).text
      // append-only 流无法撤回已发出的内容；出现不一致时停止增量输出，由 block-end 校正。
      if (!rewritten.startsWith(block.emittedText)) {
        block.diverged = true
        continue
      }
      const delta = rewritten.slice(block.emittedText.length)
      block.emittedText = rewritten
      if (delta.length > 0) yield { ...chunk, text: delta }
      continue
    }
    if (chunk.type === 'block-end' && chunk.block.type === 'text') {
      const block = openTextBlock(chunk.index)
      const rewritten = rewriteTextFromState(chunk.block.text, block.initialState, options, block.choices)
      state = rewritten.state

      // 把待决尾部先作为合法 delta 发出，让流式累计文本与最终 block 保持一致。
      if (!block.diverged && rewritten.text.startsWith(block.emittedText)) {
        const delta = rewritten.text.slice(block.emittedText.length)
        if (delta.length > 0) {
          yield { type: 'text-delta', index: chunk.index, text: delta }
        }
      }
      textBlocks.delete(chunk.index)
      yield { ...chunk, block: { ...chunk.block, text: rewritten.text } }
      continue
    }

    if (chunk.type === 'finish' && textBlocks.size > 0) {
      // error/aborted 或 delta-only provider 可能没有 block-end；结束前仍不能泄漏待决原生表情。
      for (const [index, block] of textBlocks) {
        const rewritten = rewriteTextFromState(block.rawText, block.initialState, options, block.choices)
        state = rewritten.state
        if (!block.diverged && rewritten.text.startsWith(block.emittedText)) {
          const delta = rewritten.text.slice(block.emittedText.length)
          if (delta.length > 0) yield { type: 'text-delta', index, text: delta }
        }
      }
      textBlocks.clear()
    }
    yield chunk
  }
}
