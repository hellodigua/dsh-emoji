// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClientConnectionRpc } from '@deepseek-ai/dsh-client-connection/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'

// Node 测试中只替换浏览器提供的图标组件。
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  IconChevronDownOutlineRegular: () => null,
}))

import {
  apply as applyClient, EMOJI_CSS, EMOJI_SELECTOR, EMOJI_SETTINGS_CARD_SELECTOR, EMOJI_STYLE_ID, EmojiSettingsController, emojiCss,
  installEmojiStyles, setEmojiDisplaySize,
} from '../src/client/index.ts'
import {
  DEFAULT_CUSTOM_PROMPT, DEFAULT_EMOJI_SETTINGS, EMOJI_SETTINGS_NAMESPACE, type EmojiSettingsDocument,
} from '../src/settings-model.ts'
import { en as emojiEn, zh as emojiZh } from '../src/client/locales.ts'
import { BUILTIN_PACK_REF, type EmojiPackSummary } from '../src/pack-model.ts'
import { visiblePackRef } from '../src/client/EmojiSettingsCard.tsx'

const BUILTIN_PACK: EmojiPackSummary = {
  ref: BUILTIN_PACK_REF,
  id: 'deepseek',
  name: '大肥鱼',
  version: '8',
  builtIn: true,
  emojiCount: 40,
  previews: [{ key: 'happy', label: 'Happy', url: '/api/dsh-emoji/assets/deepseek/8/ds_01.png' }],
}

const CUSTOM_PACK: EmojiPackSummary = {
  ref: 'my-whale@1.0.0',
  id: 'my-whale',
  name: 'My Whale',
  version: '1.0.0',
  builtIn: false,
  emojiCount: 40,
  previews: [{ key: 'happy', label: 'Happy', url: '/api/dsh-emoji/assets/my-whale/1.0.0/happy.png' }],
}

afterEach(() => {
  document.head.querySelectorAll('style').forEach(style => style.remove())
  document.body.replaceChildren()
})

describe('Web Client inline style', () => {
  it.each([
    { hotEnable: false, hasSectionView: false },
    { hotEnable: false, hasSectionView: true },
    { hotEnable: true, hasSectionView: false },
    { hotEnable: true, hasSectionView: true },
  ])('注册表情分区并保留唯一插件配置（热启用：$hotEnable，分区视图：$hasSectionView）', ({ hotEnable, hasSectionView }) => {
    let busy = hotEnable
    const listeners = new Set<() => void>()
    const changes = {
      getSnapshot: () => busy,
      subscribe: (fn: () => void) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    }
    const bundle = vi.fn(() => changes)
    const register = vi.fn((_options: {
      name: string
      label?: () => string
      inject: () => { hooks: { emojiSettings: EmojiSettingsController } }
    }) => vi.fn())
    let linked = true
    let strings: Record<string, string> = emojiZh
    const entries = () => linked ? [{ options: { id: EMOJI_SETTINGS_NAMESPACE }, module: EMOJI_SETTINGS_NAMESPACE }] : []
    const subscribe = vi.fn((_name: string, _listener: () => void) => vi.fn())
    const rpc = {
      call: vi.fn().mockResolvedValue({
        ok: true,
        value: { settings: DEFAULT_EMOJI_SETTINGS, revision: 0, writable: true, packs: [BUILTIN_PACK] },
      }),
    }
    const ctx = {
      effect: vi.fn((setup: () => unknown) => { setup() }),
      get: (name: string) => {
        if (name === 'connection') return { rpc, isLoopback: true }
        if (name === 'pluginChanges' && hotEnable) return { bundle }
      },
      locale: { register: vi.fn(() => vi.fn()), bind: () => (key: string) => strings[key] },
      on: vi.fn(() => vi.fn()),
      remote: { $on: vi.fn(() => vi.fn()) },
      slots: {
        inject: vi.fn((_name: string, setup: () => () => void) => setup()),
        register, entries, subscribe,
        snapshot: (key: string) => key === 'factory:settings.section.view' && hasSectionView ? [{}] : [],
      },
    }

    applyClient(ctx as unknown as ClientContext)

    if (hotEnable) {
      expect(bundle).toHaveBeenCalledWith('dsh-emoji')
      listeners.forEach(fn => fn())
      expect(rpc.call).not.toHaveBeenCalled()
      busy = false
      listeners.forEach(fn => fn())
      expect(listeners.size).toBe(0)
    }
    expect(rpc.call).toHaveBeenCalledTimes(1)
    const section = register.mock.calls[0]![0]
    expect(section).toMatchObject({ name: 'settings.section', id: EMOJI_SETTINGS_NAMESPACE })
    expect(section.label?.()).toBe('表情')
    strings = emojiEn
    expect(section.label?.()).toBe('Emoji')
    expect(register).toHaveBeenCalledTimes(hasSectionView ? 1 : 2)
    const sync = subscribe.mock.calls[0]![1]
    linked = false
    sync()
    expect(register).toHaveBeenCalledTimes(2)
    const card = register.mock.calls[1]![0]
    expect(card).toMatchObject({ name: 'plugins.bundle.config', key: EMOJI_SETTINGS_NAMESPACE })
    expect(card).not.toHaveProperty('order')
    expect(section.inject().hooks.emojiSettings).toBe(card.inject().hooks.emojiSettings)
    linked = true
    sync()
    const disposeCard = register.mock.results[1]!.value
    expect(disposeCard).toHaveBeenCalledTimes(hasSectionView ? 1 : 0)
    ctx.slots.inject.mock.results[1]!.value()
    expect(disposeCard).toHaveBeenCalledTimes(1)
    expect(subscribe.mock.results[0]!.value).toHaveBeenCalledOnce()
  })

  it('设置卡片提供键集合完全一致的中英文文案', () => {
    expect(emojiZh.title).toBe('表情')
    expect(emojiEn.title).toBe('Whale Emoji')
    expect(emojiZh.expand).toBe('展开设置')
    expect(emojiEn.collapse).toBe('Collapse settings')
    expect(emojiZh['action.save']).toBe('保存')
    expect(emojiEn['action.save']).toBe('Save')
    expect(emojiZh['prompt.label']).toBe('附加提示词（可选）')
    expect(emojiZh['prompt.example']).toContain('不需要时不使用')
    expect(emojiZh['mode.frequent.description']).toContain('在所有对话回复中加入一个合适的表情')
    expect(emojiEn['mode.frequent.description']).toContain('every conversational reply')
    expect(emojiZh['limit.note']).toContain('智能模式每回合最多 3 张')
    expect(emojiZh['limit.note']).toContain('超出时保留原字符')
    expect(emojiEn['limit.note']).toContain('Frequent keeps up to 4')
    expect(emojiEn['limit.note']).toContain('One is usually enough')
    expect(emojiEn['action.usePromptExample']).toBe('Use example')
    expect(emojiZh['pack.builtinSuffix']).toBe('(内置)')
    expect(emojiEn['pack.builtinSuffix']).toBe(' (Built in)')
    expect(Object.keys(emojiZh).sort()).toEqual(Object.keys(emojiEn).sort())
  })

  it('隐藏内置包的技术版本标识，但保留用户包版本用于区分', () => {
    expect(visiblePackRef(BUILTIN_PACK)).toBeUndefined()
    expect(visiblePackRef(CUSTOM_PACK)).toBe('my-whale@1.0.0')
  })

  it('只声明本插件路由选择器和目标行内尺寸', () => {
    expect(EMOJI_SELECTOR).toBe('img[src*="/api/dsh-emoji/assets/"]:not([data-dsh-emoji-pack-preview])')
    expect(EMOJI_CSS).toContain('display: inline-block !important')
    expect(EMOJI_CSS).toContain('width: 1.5em !important')
    expect(EMOJI_CSS).toContain('height: 1.5em !important')
    expect(EMOJI_CSS).toContain('vertical-align: -0.3em !important')
    expect(EMOJI_CSS).toContain(`${EMOJI_SETTINGS_CARD_SELECTOR}:hover`)
    expect(EMOJI_CSS).toContain(`${EMOJI_SETTINGS_CARD_SELECTOR}[data-open="true"]`)
    expect(EMOJI_CSS).toContain('[data-dsh-emoji-settings-header="true"]:focus-visible')
    expect(EMOJI_CSS).toContain('transform: rotate(180deg)')
    expect(EMOJI_CSS).not.toContain('/api/dsh-meme/')
  })

  it('四档尺寸生成对应宽高与随尺寸变化的基线', () => {
    expect(emojiCss('small')).toContain('width: 1.25em !important')
    expect(emojiCss('small')).toContain('vertical-align: -0.175em !important')
    expect(emojiCss('normal')).toContain('width: 1.5em !important')
    expect(emojiCss('normal')).toContain('vertical-align: -0.3em !important')
    expect(emojiCss('large')).toContain('width: 2em !important')
    expect(emojiCss('xlarge')).toContain('width: 2.5em !important')
    expect(emojiCss('xlarge')).toContain('vertical-align: -0.8em !important')
  })

  it('设置草稿可以即时更新已安装的样式', () => {
    const dispose = installEmojiStyles(document)
    const style = document.head.querySelector<HTMLStyleElement>(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)
    setEmojiDisplaySize('small', document)
    expect(style?.textContent).toBe(emojiCss('small'))
    setEmojiDisplaySize('xlarge', document)
    expect(style?.textContent).toBe(emojiCss('xlarge'))
    dispose()
  })

  it('把 style 挂到 head，并在 disposer 时完整清理', () => {
    const dispose = installEmojiStyles(document)
    const style = document.head.querySelector<HTMLStyleElement>(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)
    expect(style?.dataset.plugin).toBe('dsh-emoji')
    expect(style?.textContent).toBe(EMOJI_CSS)
    dispose()
    expect(document.head.querySelector(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)).toBeNull()
  })

  it('同一文档不会重复注入，且按反向顺序释放时保留最后一个 owner', () => {
    const disposeFirst = installEmojiStyles(document)
    const disposeSecond = installEmojiStyles(document)
    expect(document.head.querySelectorAll(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)).toHaveLength(1)
    disposeSecond()
    expect(document.head.querySelectorAll(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)).toHaveLength(1)
    disposeFirst()
    expect(document.head.querySelectorAll(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)).toHaveLength(0)
  })

  it('按正向顺序释放时也保留最后一个 owner，disposer 重复调用无副作用', () => {
    const disposeFirst = installEmojiStyles(document)
    const disposeSecond = installEmojiStyles(document)
    disposeFirst()
    disposeFirst()
    expect(document.head.querySelectorAll(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)).toHaveLength(1)
    disposeSecond()
    disposeSecond()
    expect(document.head.querySelectorAll(`style[data-plugin-css=${JSON.stringify(EMOJI_STYLE_ID)}]`)).toHaveLength(0)
  })

  it('样式选择器命中 emoji 图片但不命中普通图片和大图插件', () => {
    document.body.innerHTML = [
      '<p>文字<img id="emoji" src="http://127.0.0.1:3080/api/dsh-emoji/assets/deepseek/ds_01.png">后续文字</p>',
      '<img id="pack-preview" data-dsh-emoji-pack-preview="true" src="http://127.0.0.1:3080/api/dsh-emoji/assets/deepseek/8/ds_02.png">',
      '<img id="plain" src="https://example.com/plain.png">',
      '<img id="meme" src="http://127.0.0.1:3080/api/dsh-meme/01.png">',
    ].join('')
    expect(document.querySelectorAll(EMOJI_SELECTOR)).toHaveLength(1)
    expect(document.querySelector(EMOJI_SELECTOR)?.id).toBe('emoji')
    expect(document.querySelector('#emoji')?.parentElement?.tagName).toBe('P')
  })
})

describe('Web Client settings controller', () => {
  it('读取、暂存、保存与恢复默认都采用 Host revision', async () => {
    let document: EmojiSettingsDocument = {
      settings: { ...DEFAULT_EMOJI_SETTINGS },
      revision: 0,
      writable: true,
      packs: [BUILTIN_PACK],
    }
    const requests: Array<{ endpoint: string; payload: unknown }> = []
    const rpc = {
      call: async (_channel: string, endpoint: string, payload: unknown) => {
        requests.push({ endpoint, payload })
        if (endpoint === 'dsh-emoji-settings/save') {
          const request = payload as { settings: EmojiSettingsDocument['settings']; expectedRevision: number }
          document = { ...document, settings: request.settings, revision: request.expectedRevision + 1 }
        }
        if (endpoint === 'dsh-emoji-settings/reset') {
          const request = payload as { expectedRevision: number }
          document = {
            ...document,
            settings: { ...DEFAULT_EMOJI_SETTINGS },
            revision: request.expectedRevision + 1,
          }
        }
        return { ok: true as const, value: document }
      },
    } as ClientConnectionRpc
    const controller = new EmojiSettingsController(rpc, true)

    await controller.refresh()
    expect(controller.getSnapshot()).toMatchObject({ status: 'ready', revision: 0, dirty: false })
    controller.editMode('frequent')
    controller.editDisplaySize('small')
    controller.editCustomPrompt('把表情放在最相关的转折句后。')
    expect(controller.getSnapshot()).toMatchObject({
      draft: {
        mode: 'frequent',
        displaySize: 'small',
        customPrompt: '把表情放在最相关的转折句后。',
      },
      dirty: true,
    })

    controller.save()
    await vi.waitFor(() => {
      expect(controller.getSnapshot()).toMatchObject({ revision: 1, dirty: false, saved: true })
    })
    expect(requests.at(-1)).toEqual({
      endpoint: 'dsh-emoji-settings/save',
      payload: {
        settings: {
          mode: 'frequent',
          displaySize: 'small',
          blockDisplaySize: 'normal',
          customPrompt: '把表情放在最相关的转折句后。',
          activePack: BUILTIN_PACK_REF,
          inlineEnabled: true,
          blockEnabled: false,
          hideUnmatched: false,
          blockPack: '',
          packRevision: 0,
        },
        expectedRevision: 0,
      },
    })

    controller.reset()
    await vi.waitFor(() => {
      expect(controller.getSnapshot()).toMatchObject({
        persisted: {
          mode: 'auto',
          displaySize: 'normal',
          customPrompt: DEFAULT_CUSTOM_PROMPT,
          activePack: BUILTIN_PACK_REF,
        },
        revision: 2,
      })
    })
    expect(requests.at(-1)).toEqual({ endpoint: 'dsh-emoji-settings/reset', payload: { expectedRevision: 1 } })
  })

  it('非 loopback 页面不发请求并展示不可用状态', async () => {
    const call = vi.fn()
    const controller = new EmojiSettingsController({ call } as unknown as ClientConnectionRpc, false)
    await controller.refresh()
    expect(call).not.toHaveBeenCalled()
    expect(controller.getSnapshot()).toMatchObject({
      status: 'unavailable', writable: false, error: 'loopbackRequired',
    })
  })

  it('把 Host 错误码收敛为可本地化的客户端错误码', async () => {
    const rpc = {
      call: vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          value: { settings: DEFAULT_EMOJI_SETTINGS, revision: 0, writable: true, packs: [BUILTIN_PACK] },
        })
        .mockResolvedValueOnce({
          ok: false,
          error: { code: 'settings-conflict', message: 'canonical English wire message', details: {} },
        }),
    } as unknown as ClientConnectionRpc
    const controller = new EmojiSettingsController(rpc, true)
    await controller.refresh()
    controller.editMode('frequent')
    controller.save()
    await vi.waitFor(() => {
      expect(controller.getSnapshot()).toMatchObject({ saving: false, error: 'conflict' })
    })
    controller.editCustomPrompt('keep this draft')
    controller.save()
    expect(rpc.call).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot()).toMatchObject({
      draft: { customPrompt: 'keep this draft' }, error: 'conflict',
    })
  })

  it('上传包、暂存选择和软移除不会绕过设置 revision', async () => {
    let packs = [BUILTIN_PACK] as EmojiPackSummary[]
    let packRevision = 0
    const rpc = {
      call: vi.fn(async (_channel: string, endpoint: string, payload: unknown) => {
        if (endpoint === 'dsh-emoji-settings/pack-upload') {
          expect((payload as { archiveBase64: string }).archiveBase64).toBe('UEsDBA==')
          packs = [BUILTIN_PACK, CUSTOM_PACK]
          packRevision += 1
        }
        if (endpoint === 'dsh-emoji-settings/pack-remove') {
          expect(payload).toEqual({ packRef: CUSTOM_PACK.ref })
          packs = [BUILTIN_PACK]
          packRevision += 1
        }
        return {
          ok: true as const,
          value: { settings: { ...DEFAULT_EMOJI_SETTINGS, packRevision }, revision: packRevision, writable: true, packs },
        }
      }),
    } as unknown as ClientConnectionRpc
    const controller = new EmojiSettingsController(rpc, true)
    await controller.refresh()

    controller.uploadPack(new File([Uint8Array.from([0x50, 0x4b, 0x03, 0x04])], 'pack.zip', { type: 'application/zip' }))
    await vi.waitFor(() => expect(controller.getSnapshot().packNotice).toBe('uploaded'))
    expect(controller.getSnapshot().packs).toHaveLength(2)

    controller.editActivePack(CUSTOM_PACK.ref)
    expect(controller.getSnapshot()).toMatchObject({ draft: { activePack: CUSTOM_PACK.ref }, dirty: true })
    controller.removePack(CUSTOM_PACK.ref)
    await vi.waitFor(() => expect(controller.getSnapshot().packNotice).toBe('removed'))
    expect(controller.getSnapshot()).toMatchObject({
      draft: { activePack: BUILTIN_PACK_REF },
      persisted: { packRevision: 2 },
      revision: 2,
      dirty: false,
    })
  })

  it('跨标签包目录变更通过 packRevision 触发重读', async () => {
    const rpc = {
      call: vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          value: { settings: DEFAULT_EMOJI_SETTINGS, revision: 0, writable: true, packs: [BUILTIN_PACK] },
        })
        .mockResolvedValueOnce({
          ok: true,
          value: {
            settings: { ...DEFAULT_EMOJI_SETTINGS, packRevision: 1 },
            revision: 1,
            writable: true,
            packs: [BUILTIN_PACK, CUSTOM_PACK],
          },
        }),
    } as unknown as ClientConnectionRpc
    const controller = new EmojiSettingsController(rpc, true)
    await controller.refresh()

    controller.invalidate()
    await vi.waitFor(() => expect(controller.getSnapshot().packs).toHaveLength(2))
    expect(controller.getSnapshot()).toMatchObject({
      persisted: { packRevision: 1 }, revision: 1, dirty: false,
    })
  })

  it('缓慢 refresh 返回时不覆盖请求发出后新建的草稿', async () => {
    let resolveRefresh!: (value: unknown) => void
    const rpc = {
      call: vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          value: { settings: DEFAULT_EMOJI_SETTINGS, revision: 0, writable: true, packs: [BUILTIN_PACK] },
        })
        .mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = resolve })),
    } as unknown as ClientConnectionRpc
    const controller = new EmojiSettingsController(rpc, true)
    await controller.refresh()

    controller.invalidate()
    await vi.waitFor(() => expect(rpc.call).toHaveBeenCalledTimes(2))
    controller.editCustomPrompt('keep the newer draft')
    resolveRefresh({
      ok: true,
      value: {
        settings: { ...DEFAULT_EMOJI_SETTINGS, mode: 'frequent', packRevision: 1 },
        revision: 1,
        writable: true,
        packs: [BUILTIN_PACK],
      },
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(controller.getSnapshot()).toMatchObject({
      persisted: { mode: 'auto', packRevision: 0 },
      draft: { customPrompt: 'keep the newer draft' },
      revision: 0,
      dirty: true,
    })
  })

  it('按 attachment-error reason 本地化表情包业务错误', async () => {
    const rpc = {
      call: vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          value: { settings: DEFAULT_EMOJI_SETTINGS, revision: 0, writable: true, packs: [BUILTIN_PACK] },
        })
        .mockResolvedValueOnce({
          ok: false,
          error: { code: 'attachment-error', message: 'canonical wire message', details: { reason: 'pack-conflict' } },
        }),
    } as unknown as ClientConnectionRpc
    const controller = new EmojiSettingsController(rpc, true)
    await controller.refresh()
    controller.uploadPack(new File([Uint8Array.from([0x50, 0x4b, 0x03, 0x04])], 'pack.zip'))
    await vi.waitFor(() => expect(controller.getSnapshot().error).toBe('packConflict'))
  })
})


describe('standalone sticker layout', () => {
  it('uses block layout and a separate pixel size while preserving inline styles', () => {
    const css = emojiCss('small', 'large')
    expect(css).toContain('width: 1.25em !important')
    expect(css).toContain('[src$="#dsh-emoji-block"]')
    expect(css).toContain('display: block !important')
    expect(css).toContain('width: 200px !important')
    expect(css).toContain('max-width: 100% !important')
    const dispose = installEmojiStyles(document, 'small')
    setEmojiDisplaySize('small', document, 'xlarge')
    expect(document.head.textContent).toContain('width: 240px !important')
    dispose()
  })
})


it('keeps inline and standalone sizes independent across pack switches and saves', async () => {
  let saved: EmojiSettingsDocument = {
    settings: { ...DEFAULT_EMOJI_SETTINGS }, revision: 0, writable: true,
    packs: [BUILTIN_PACK, { ...CUSTOM_PACK, displayMode: 'block' }],
  }
  const rpc = { call: async (_channel: string, endpoint: string, payload: unknown) => {
    if (endpoint.endsWith('/save')) {
      saved = { ...saved, settings: (payload as { settings: EmojiSettingsDocument['settings'] }).settings, revision: saved.revision + 1 }
    }
    return { ok: true as const, value: saved }
  } } as ClientConnectionRpc
  const controller = new EmojiSettingsController(rpc, true)
  await controller.refresh()
  controller.editHideUnmatched(true)
  expect(controller.getSnapshot().dirty).toBe(true)
  controller.editHideUnmatched(false)
  expect(controller.getSnapshot().dirty).toBe(false)
  controller.editHideUnmatched(true)
  controller.editDisplaySize('small')
  controller.editActivePack(CUSTOM_PACK.ref)
  controller.editDisplaySize('large', true)
  expect(controller.getSnapshot().draft).toMatchObject({
    activePack: BUILTIN_PACK_REF, inlineEnabled: true, blockEnabled: true, blockPack: CUSTOM_PACK.ref,
  })
  controller.editEnabled(true, false)
  expect(controller.getSnapshot().draft).toMatchObject({ inlineEnabled: true, blockEnabled: false, blockPack: CUSTOM_PACK.ref })
  controller.editEnabled(true, true)
  controller.editEnabled(false, false)
  expect(controller.getSnapshot().draft).toMatchObject({ displaySize: 'small', blockDisplaySize: 'large' })
  controller.save()
  await vi.waitFor(() => expect(controller.getSnapshot().saving).toBe(false))
  expect(saved.settings).toMatchObject({ displaySize: 'small', blockDisplaySize: 'large', inlineEnabled: false, blockEnabled: true, hideUnmatched: true })
  controller.editActivePack(BUILTIN_PACK.ref)
  controller.editDisplaySize('xlarge')
  expect(controller.getSnapshot().draft).toMatchObject({ displaySize: 'xlarge', blockDisplaySize: 'large' })
})
