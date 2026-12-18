import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import HttpServer from '@deepseek-ai/dsh-host-webserver'
import LlmService, {
  LlmAdapter, markAgentLoopRequest, createSystemMessage,
  type GenerateOptions, type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { configurationFixture } from './configuration-fixture.ts'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import SystemPrompt, { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import {
  applyWithPackStore, Config, DEFAULT_EMOJI_SETTINGS, EMOJI_GUIDANCE, EMOJI_KEY_SET,
} from '../src/index.ts'
import { EMOJI_SETTINGS_NS } from '../src/settings.ts'
import { EmojiPackStore } from '../src/packs.ts'
import { EMOJIS } from '../src/catalog.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    compaction: true
  }
}

const ownerRequest = { headers: { 'x-test-peer': 'owner' } }

class TextAdapter extends LlmAdapter {
  text = '你好 😊'

  async *stream(): AsyncIterable<StreamChunk> {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: this.text }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: this.text } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

let context: Context | undefined
let packRoot: string | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (packRoot !== undefined) await rm(packRoot, { recursive: true, force: true })
  packRoot = undefined
})

async function setup(options?: { settings?: boolean; initialize?: () => Promise<void> }): Promise<{ ctx: Context; adapter: TextAdapter; packs: EmojiPackStore; fiber: Fiber }> {
  const adapter = new TextAdapter()
  packRoot = await mkdtemp(join(tmpdir(), 'dsh-emoji-packs-'))
  const packs = new EmojiPackStore({ root: packRoot })
  if (options?.initialize) vi.spyOn(packs, 'initialize').mockImplementationOnce(options.initialize)
  const fixture = await configurationFixture({
    settings: options?.settings === true,
    plugin: { Config, inject: ['llm', 'systemPrompt'], apply: (ctx: Context, config: Config) => applyWithPackStore(ctx, config, packs) },
    prepare: (ctx) => {
      ctx.plugin(SessionStore)
      ctx.plugin(PersistedSessionDataService)
      ctx.plugin(SessionProjectionRegistry)
      ctx.plugin(SystemPrompt)
      ctx.plugin(LlmService)
      ctx.inject(['llm'], child => { child.llm.registerAdapter(['test'], adapter) })
      ctx.plugin(HttpServer, { host: '127.0.0.1', port: 0 })
      ctx.plugin(Connection)
      context = ctx
    },
  })
  context = fixture.ctx
  context.connection.authentication.register({
    authenticate: ({ headers }) => {
      const peer = headers instanceof Headers ? headers.get('x-test-peer') : headers['x-test-peer']
      return peer === 'owner' ? fixture.ctx.connection.browserPeer : undefined
    },
  })
  const fiber = [...context.loader.entries()].find(entry => entry.options.id === 'dsh-emoji')!.fiber!
  return { ctx: context, adapter, packs, fiber }
}

async function customPackArchive(displayMode?: 'inline' | 'block'): Promise<Uint8Array> {
  const png = new Uint8Array(await readFile(new URL('../assets/emoji/deepseek/ds_02.png', import.meta.url)))
  return zipSync({
    'pack.json': strToU8(JSON.stringify({
      schemaVersion: 1, keySet: EMOJI_KEY_SET, id: 'custom-blue', name: 'Custom Blue', version: '1.0.0', displayMode,
    })),
    ...Object.fromEntries(EMOJIS.map(emoji => [`images/${emoji.key}.png`, png])),
  })
}

async function modelText(ctx: Context, legacy = false): Promise<string> {
  const system = renderPrompt(await ctx.systemPrompt.assemble())
  const request = markAgentLoopRequest<GenerateOptions>({
    provider: 'test', model: 'test',
    ...(legacy ? { messages: [], system } : {
      messages: [createSystemMessage(system)],
    }),
  })
  for await (const chunk of ctx.llm.stream(request)) {
    if (chunk.type === 'block-end' && chunk.block.type === 'text') return chunk.block.text
  }
  throw new Error('test adapter did not return a text block')
}

describe('real Cordis service composition', () => {
  it('素材仍在扫描时的设置请求等待就绪，避免热启用返回 404 或空列表', async () => {
    const scan = Promise.withResolvers<void>()
    const initialize = vi.fn(() => scan.promise)
    const starting = setup({ settings: true, initialize })
    try {
      // 连接服务可能先于插件启动，需等到素材扫描开始再发请求。
      await vi.waitFor(() => {
        expect(context?.get('connection')).toBeDefined()
        expect(initialize).toHaveBeenCalledOnce()
      })
      const connection = context!.connection
      const shared = connection.createSharedFetchHandler('/api')
      const read = shared.fetch(new Request('http://localhost/api/dsh-emoji-settings/get', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: 'early', method: 'dsh-emoji-settings/get', payload: {} }),
      }), connection.browserPeer)
      const returned = vi.fn()
      void read.then(returned)
      await new Promise(resolve => setImmediate(resolve))
      expect(returned).not.toHaveBeenCalled()
      scan.resolve()
      expect((await (await read).json()).result).toMatchObject({ ok: true, value: { packs: [{ builtIn: true }] } })
    } finally {
      scan.resolve()
      await starting
    }
  })

  it('卸载时移除共享 API 路由和设置命名空间', async () => {
    const { ctx, fiber } = await setup({ settings: true })
    const shared = ctx.connection.createSharedFetchHandler('/api')
    const request = () => new Request('http://localhost/api/dsh-emoji-settings/get', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({type:'client-request',rpcId:'lifecycle',method:'dsh-emoji-settings/get',payload:{}}),
    })
    await vi.waitFor(async () => expect((await (await shared.fetch(request(), ctx.connection.browserPeer)).json()).result.ok).toBe(true))
    await fiber.dispose()
    expect((await shared.fetch(request(), ctx.connection.browserPeer)).status).toBe(404)
    expect(ctx.settings.describe().map(entry => entry.ns)).not.toContain(EMOJI_SETTINGS_NS)
  })
  it('兼容顶层 system 的请求', async () => {
    const { ctx } = await setup()
    expect(await modelText(ctx, true)).toContain('你好 ![😊](')
  })
  it('注册 Unicode 表情提示、转写流和真实临时端口素材路由', async () => {
    const { ctx } = await setup()
    expect(renderPrompt(await ctx.systemPrompt.assemble())).toContain(EMOJI_GUIDANCE)

    const text = await modelText(ctx)
    expect(text).toContain('你好 ![😊](')
    const image = /!\[😊\]\(([^)]+)\)/.exec(text)?.[1]
    expect(image).toContain(`http://127.0.0.1:${String(ctx.webServer.port)}/api/dsh-emoji/assets/deepseek/8/ds_01.png`)

    expect((await fetch(String(image))).status).toBe(401)
    const response = await fetch(String(image), ownerRequest)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
  })

  it('跨过运行时 scope 与树外模块身份边界，仍能转写主请求', async () => {
    const { ctx, adapter } = await setup()
    const system = renderPrompt(await ctx.systemPrompt.assemble())
    const request: GenerateOptions = {
      provider: 'test', model: 'test', messages: [], system,
    }
    // Loader 会给实际 LLM 服务附带 scope filter；插件监听必须是 global，
    // 否则提示词生效但最终正文中的受控 Unicode 表情不会进入转写器。
    const foreignScope = { [Context.filter]: () => false }
    const stream = ctx.waterfall(
      foreignScope as never,
      'llm/stream',
      request,
      () => adapter.stream(),
    ) as AsyncIterable<StreamChunk>

    let text = ''
    for await (const chunk of stream) {
      if (chunk.type === 'block-end' && chunk.block.type === 'text') text = chunk.block.text
    }
    expect(text).toContain('![😊](')
  })

  it('不改写带 purpose 的压缩与标题等辅助模型调用', async () => {
    const { ctx } = await setup()
    const system = renderPrompt(await ctx.systemPrompt.assemble())
    const request: GenerateOptions = {
      provider: 'test', model: 'test', messages: [], system, purpose: 'compaction',
    }

    let text = ''
    for await (const chunk of ctx.llm.stream(request)) {
      if (chunk.type === 'block-end' && chunk.block.type === 'text') text = chunk.block.text
    }
    expect(text).toBe('你好 😊')
  })

  it('disposer 移除提示、流转写和素材路由', async () => {
    const { ctx, fiber } = await setup()

    await fiber.dispose()
    expect(renderPrompt(await ctx.systemPrompt.assemble())).not.toContain('dsh-inline-reaction:mode=')
    expect(await modelText(ctx)).toBe('你好 😊')
    expect((await fetch(`http://127.0.0.1:${String(ctx.webServer.port)}/api/dsh-emoji/assets/deepseek/ds_01.png`, ownerRequest)).status).toBe(404)
  })

  it('持久化设置可在关闭、智能与高频之间实时切换', async () => {
    const { ctx, adapter, fiber } = await setup({ settings: true })
    const promptChanged = vi.fn()
    ctx.on('system-prompt/change', promptChanged)
    const ns = EMOJI_SETTINGS_NS
    expect(ctx.settings.describe().find(entry => entry.ns === ns)?.value).toEqual(DEFAULT_EMOJI_SETTINGS)

    await ctx.settings.update(ns, { displaySize: 'small' })
    expect(promptChanged).not.toHaveBeenCalled()

    await ctx.settings.update(ns, { mode: 'off' })
    expect([...ctx.loader.entries()].find(entry => entry.options.id === ns)?.fiber).toBe(fiber)
    expect(promptChanged).toHaveBeenCalled()
    expect(ctx.settings.describe().find(entry => entry.ns === ns)?.autoGenerate).toBe(false)
    await vi.waitFor(async () => {
      expect(renderPrompt(await ctx.systemPrompt.assemble())).not.toContain('dsh-inline-reaction:mode=')
    })
    expect(await modelText(ctx)).toBe('你好 😊')

    await ctx.settings.update(ns, {
      mode: 'frequent',
      customPrompt: '严肃内容跳过表情，其余优先把表情放在最相关的转折句后。',
    })
    await vi.waitFor(async () => {
      const prompt = renderPrompt(await ctx.systemPrompt.assemble())
      expect(prompt).toContain('[dsh-inline-reaction:mode=frequent]')
      expect(prompt).toContain('严肃内容跳过表情，其余优先把表情放在最相关的转折句后。')
    })
    expect(await modelText(ctx)).toContain('![😊](')

    adapter.text = '模型漏掉了表情'
    expect(await modelText(ctx)).toBe('模型漏掉了表情')
  })

  it('智能模式保留三张，高频模式保留四张，并允许重复表情', async () => {
    const { ctx, adapter } = await setup({ settings: true })
    adapter.text = Array.from({ length: 5 }, (_, index) => `第${String(index + 1)}句 😊`).join('\n')

    expect((await modelText(ctx)).match(/!\[😊\]\(/g)).toHaveLength(3)

    const ns = EMOJI_SETTINGS_NS
    await ctx.settings.update(ns, { mode: 'frequent' })
    await vi.waitFor(async () => {
      expect(renderPrompt(await ctx.systemPrompt.assemble())).toContain('[dsh-inline-reaction:mode=frequent]')
    })
    expect((await modelText(ctx)).match(/!\[😊\]\(/g)).toHaveLength(4)
  })

  it('选择用户表情包后，新请求使用带包版本的稳定 URL，历史资源路由保持可读', async () => {
    const { ctx, packs } = await setup({ settings: true })
    await packs.installArchive(await customPackArchive())
    const ns = EMOJI_SETTINGS_NS
    await ctx.settings.update(ns, { activePack: 'custom-blue@1.0.0' })
    await vi.waitFor(() => expect(ctx.settings.describe().find(entry => entry.ns === ns)?.value).toMatchObject({ activePack: 'custom-blue@1.0.0' }))

    const text = await modelText(ctx)
    const image = /!\[😊\]\(([^)]+)\)/.exec(text)?.[1]
    expect(image).toContain('/api/dsh-emoji/assets/custom-blue/1.0.0/happy.png')
    const response = await fetch(String(image), ownerRequest)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
  })
})


it('按包分配提示词，在缺图开关打开后只隐藏未命中的独立表情', async () => {
  const { ctx, packs, adapter } = await setup({ settings: true })
  const png = new Uint8Array(await readFile(new URL('../assets/emoji/deepseek/ds_01.png', import.meta.url)))
  const pack = await packs.installArchive(zipSync({
    'pack.json': strToU8(JSON.stringify({
      schemaVersion: 1, keySet: 'uniemoji-core@1', kind: 'sticker', name: { en: 'Test' },
      uuid: 'd2e1dc47-5be0-4e03-9651-3f51cb53d6d4', id: 'tiny', version: '1.0.0',
      author: { id: 'author' }, displayMode: 'block',
      items: [{ id: 'joy', file: 'images/joy.png', name: { en: 'Joy' }, keys: ['happy'] }],
    })),
    'images/joy.png': png,
  }))
  await ctx.settings.update(EMOJI_SETTINGS_NS, { blockPack: pack.ref, blockEnabled: true })
  await vi.waitFor(async () => {
    const prompt = renderPrompt(await ctx.systemPrompt.assemble())
    expect(prompt).toContain('Inline or standalone: 😊=Happy/开心, 🙂=Happy/开心. Inline only:')
    expect(prompt.split('Inline only:')[1]).toContain('🤭=')
    expect(prompt.match(/🤭=/gu)).toHaveLength(1)
  })
  adapter.text = '句中 🤭\n\n😊\n\n🤭'
  expect(await modelText(ctx)).toMatch(/deepseek.*\n\n!\[😊\].*joy.png#dsh-emoji-block\)\n\n🤭$/)
  await ctx.settings.update(EMOJI_SETTINGS_NS, { hideUnmatched: true })
  await vi.waitFor(async () => expect(await modelText(ctx)).toMatch(/deepseek.*\n\n!\[😊\].*joy.png#dsh-emoji-block\)$/))
  await ctx.settings.update(EMOJI_SETTINGS_NS, { inlineEnabled: false })
  await vi.waitFor(async () => {
    const prompt = renderPrompt(await ctx.systemPrompt.assemble())
    expect(prompt).toContain('alone in its own paragraph')
    expect(prompt).not.toContain('🤭=')
    expect(prompt).toContain('🙂=Happy/开心')
  })
  expect(await modelText(ctx)).toMatch(/^句中 🤭\n\n!\[😊\].*joy.png#dsh-emoji-block\)$/)
})

it('keeps an existing standalone selection, adds inline independently, and can turn both off', async () => {
  const { ctx, packs, adapter } = await setup({ settings: true })
  await packs.installArchive(await customPackArchive('block'))
  await ctx.settings.update(EMOJI_SETTINGS_NS, { activePack: 'custom-blue@1.0.0' })
  await vi.waitFor(async () => {
    expect(renderPrompt(await ctx.systemPrompt.assemble())).toContain('alone in its own paragraph')
  })
  expect(await modelText(ctx)).toBe('你好 😊')
  adapter.text = '你好 😊\n\n😊'
  const text = await modelText(ctx)
  const url = /!\[😊\]\(([^)]+)\)/.exec(text)?.[1]
  expect(url).toMatch(/#dsh-emoji-block$/)
  expect((await fetch(String(url), ownerRequest)).status).toBe(200)
  await ctx.settings.update(EMOJI_SETTINGS_NS, {
    activePack: DEFAULT_EMOJI_SETTINGS.activePack, inlineEnabled: true, blockPack: 'custom-blue@1.0.0', blockEnabled: true,
  })
  await vi.waitFor(async () => expect(renderPrompt(await ctx.systemPrompt.assemble())).toContain('For emphasis'))
  expect(await modelText(ctx)).toMatch(/你好 !\[😊\].*deepseek.*\n\n!\[😊\].*custom-blue.*#dsh-emoji-block\)/)
  await ctx.settings.update(EMOJI_SETTINGS_NS, { blockEnabled: false })
  await vi.waitFor(async () => {
    expect(renderPrompt(await ctx.systemPrompt.assemble())).not.toContain('alone in its own paragraph')
  })
  expect(await modelText(ctx)).not.toContain('#dsh-emoji-block')
  expect(await modelText(ctx)).toMatch(/deepseek.*\n\n😊$/)
  await ctx.settings.update(EMOJI_SETTINGS_NS, { inlineEnabled: false })
  await vi.waitFor(async () => expect(renderPrompt(await ctx.systemPrompt.assemble())).not.toContain('dsh-inline-reaction:mode='))
  expect(await modelText(ctx)).toBe(adapter.text)
})
