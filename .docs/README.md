# 项目介绍

`dsh-emoji` 是一个独立的 DeepSeek Harness Profile Bundle，为 Web Assistant 回复提供受控 Unicode 表情选择、LLM 流确定性转写、PNG / WebP 素材路由、行内表情、独立大图和实时频率配置。当前运行时内置 40 张透明蓝色正面鲸鱼表情，不修改 DSH core，也不实现用户输入选择器或 TUI 渲染。

# 技术栈

- 语言：TypeScript、ESM、Node.js `^24.22.3 || >=26.13.1`；切片脚本使用 Python 与 Pillow。
- 框架/库：Cordis、React、DSH llm/system-prompt/settings/connection/host-webserver、mdast CommonMark 解析器。
- 构建与依赖管理：pnpm 11、TypeScript、tsdown
- 测试：Vitest、JSDOM、DSH `0.3.0-rc.2` 公共 npm 模块集成验证

# 关键功能

- system prompt 使用英文技术默认值，以紧凑的 `Unicode=English/中文` 目录按位置列出可用字符（最多 42 个，对应 40 个核心语义 key）；模型不接触内部 key，也不注册表情 Function Call。
- Host 用 global `llm/stream` 监听跨过运行时 scope，根据请求内模式标记在安全的 `text-delta` 边界增量转写受控 Unicode 表情，并让最终 text block 与累计增量保持一致，不触发第二次模型调用。
- `/api/dsh-emoji/assets/` 按运行时表情包索引白名单提供 PNG 和静态 WebP，内置包仍来自发布产物。
- 设置页接受固定语义包 `dsh-emoji-core@1` 和 UniEmoji 包 `uniemoji-core@1`，按不可变 `id@version` 保存到 `$DSH_HOME/emoji-packs/`，支持预览、按位置启用和软移除。
- `./client` 注入可释放样式，把插件图片显示为小、正常、偏大、大四档行内尺寸；默认“正常”为 `1.5em`。独立大图使用另一组尺寸，默认 160px。
- 「设置 → 表情」和「插件 → dsh-emoji」共用同一份设置草稿，支持中英文界面，提供关闭、智能、高频三档策略，以及默认留空、最多 4000 字符的附加提示词；空白时明确说明内置规则仍生效，并可一键填入本地化示例继续修改。
- Loader Config 是配置事实来源，SettingsForms 投影 `dsh-emoji` 配置条目，由 ConfigEditor 持久化到当前 Profile 的 `cordis.patch.yml`；共享 `/api` 下的认证 RPC 只读写本插件配置。
- Host RPC 返回稳定错误码与英文 canonical message；Client controller 把错误收敛为有限状态，设置卡片再按当前 DSH locale 显示。
- system prompt 随设置实时更新；请求内的模式标记决定该次流是否转写。缺图默认保留原字符，开启「隐藏未匹配的表情」可省略缺图表情。
- 智能模式允许零张且在程序层最多保留 3 张表情；高频模式要求所有对话回复都加入一个匹配情绪的表情，程序最多保留 4 张。两种展示位置共享上限，关闭的位置与超额表情保留原字符。40 个规范 Unicode 字符和 `😄`／`🙂` 两个明确别名会被转写；其他 Unicode、双冒号文本和代码／链接内容保持原样。
- 切片脚本按 SHA-256 识别当前 `8×5` 正面鲸鱼完整版总览图，共维护 40 张 `128×128 RGBA PNG`。
- Profile Bundle 同时装配 Host half 与 Web Client half。
- 当前插件开发基线为 DSH `0.3.0-rc.2`：Web 配置使用 `settings.section`，插件详情页复用该分区或通过 `plugins.bundle.config` 挂载卡片。素材路由依赖 `webServer`，配置使用 volatile Config 与 `SettingsForms`。

# 目录结构

- `src/index.ts`：Host 插件入口。
- `src/request-mode.ts`：从有效系统提示快照读取本次请求的模式。
- `src/settings-routes.ts`：共享 Connection API 上的精确设置路由和线协议校验。
- `src/reaction-emoji.ts`：40 个规范 Unicode 字符、两个常见输入别名与内部 key 的明确映射。
- `src/reactions.ts`：受控 Unicode 表情与插件图片的 Markdown 安全转写。
- `src/catalog.deepseek.ts`：40 张正面鲸鱼表情的运行时 catalog 与当前源图 SHA-256。
- `EMOJI_KEYS.md`：面向表情作者的公开核心语义契约、绘制边界与投稿检查清单。
- `src/search.ts`：本地加权检索。
- `src/assets.ts`：PNG 和静态 WebP 的 HTTP 白名单路由。
- `src/stickers.ts`：UniEmoji 清单解析和静态 WebP 尺寸预检。
- `src/settings-model.ts`：Host/Client 共用设置与 RPC 数据契约。
- `src/settings.ts`：设置 schema、持久化快照和自有 RPC。
- `src/client/index.ts`：Web 行内样式、设置失效同步和卡片注册。
- `src/client/EmojiSettingsCard.tsx`：插件配置卡片。
- `src/client/settings-controller.ts`：设置页状态、revision 与网络竞态控制。
- `scripts/release.mjs`：供本地与 CI 使用的纯校验入口，负责构建、检查干净工作区和验证 npm tarball 边界，不执行网络写操作。
- `.github/workflows/release.yml`：拒绝 lightweight tag，校验 annotated tag 的版本与 `main` 历史，通过 npm Trusted Publisher 发布同一份 tarball，并创建 GitHub Release。
- `scripts/slice-deepseek-sheet.py`、`assets/emoji/deepseek/`：确定性切片工具与运行时素材。
- `src/catalog.generated.ts`、`assets/emoji/bilibili/`：不进入运行时和发布包的素材生成参考。
- `tests/`：catalog、检索、Unicode 表情流、路由、Client 生命周期、设置和包结构验证。

# 边界

- 运行时不得读取用户下载目录或兄弟素材仓库。
- 样式不得命中普通图片或 `dsh-meme` 图片。
- 设置路由使用 DSH Connection 的 Host/Origin 与 Cookie 认证，Client 依照 `connection.isLoopback` 开放设置入口；只读写本插件命名空间。
- `auto` 的触发时机以及 `frequent` 的强制频率仍依赖模型遵循提示词，插件不会在模型漏掉表情时自动补图。
- 用户定义的表情偏好、插入位置和跳过场景依赖模型遵循提示词；程序只负责 Unicode 白名单、Markdown 边界和分档数量上限，不判断回答情绪。
- 内置素材由维护者确认可随 `dsh-emoji` 分发，但不纳入 MIT，也不授予脱离本项目单独再分发的权利。

# 专题文档

- [中文 README](../README.md) 是仓库默认入口；[English README](../README.en.md) 使用独立英文 Banner 与对话预览，两种语言互相链接。
- [代码库摘要](codebase-summary.md)：运行时主链路、关键文件和验证入口。
- [System Prompt 中文对照](prompt.md)：运行时英文提示词的中文核对稿、动态拼装顺序、模式差异和 Unicode 白名单。
- [表情频率配置](features/emoji-settings.md)：设置数据流、安全边界、动态生效语义与阶段限制。
- [用户表情包](features/user-emoji-packs.md)：ZIP 契约、安装事务、历史 URL、软移除和并发边界。
- [npm 发布](features/release.md)：无 scope 包名、tarball 边界、tag 驱动的 Trusted Publishing 和失败恢复语义。
- [核心语义契约](../EMOJI_KEYS.md)：40 个稳定 key 的规范含义、相近语义边界和绘制要求。

# 当前验证状态

- DSH peers 使用 `^0.1.7-rc.2 || ^0.2.0-rc.2 || ^0.2.2-rc.5 || ^0.3.0-rc.2`；本地开发依赖固定为精确 `0.3.0-rc.2`，部署由 Web Profile 提供共享运行时。精确发行版的声明见 `package.json#dsh.compatibility.dshReleases`。
- 自动化检查覆盖类型、包结构、系统消息快照、设置路由、状态竞态、PNG 校验、40 项规范映射、两个输入别名、多码点 grapheme、Unicode 原文保留及 CommonMark 边界。
- 40 张切片均为 `128×128 RGBA PNG`，四角透明。
- system prompt 使用 `[dsh-inline-reaction:mode=…]` 私有标记，不向模型暴露插件包名或内部 key；智能模式允许零张，高频模式要求所有对话回复都加入一个匹配反应，并列出启用包实际覆盖的 `Unicode=English/中文` 目录。Host 只精确转写白名单字符，不做情绪推断或兜底；相邻受控表情、模型直出的插件图片、未知 Unicode 与 Markdown 边界由转写器独立处理。模型是否遵循频率仍属于概率行为。
- 蓝色正面鲸鱼素材使用缓存版本 `v=8`，素材 ID 与总览图 1～40 编号严格一致，全部预览和路由拒绝边界由自动化测试覆盖。
- 公共包名为 `dsh-emoji`；`npm run release:check` 是 CI 与本地演练入口，正式发布由 `main` 历史上的 `v*` tag 触发 `.github/workflows/release.yml`，并通过绑定 `hellodigua/dsh-emoji` 的 npm Trusted Publisher 完成。
