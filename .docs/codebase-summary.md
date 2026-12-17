# 代码库摘要

## 运行时主链路

1. `src/index.ts` 根据实时 Settings 生成带 `[dsh-inline-reaction:mode=…]` 的英文 canonical system prompt，将用户可编辑的 `customPrompt` 夹在频率策略与不可编辑约束之间；提示以 `Unicode=English/中文` 紧凑目录按展示位置列出已启用表情包覆盖的字符，不向模型暴露内部 key 或插件包名。
2. Agent 在面向用户的自然语言正文中，根据上下文选择一个规范 Unicode 表情；智能模式只在表情能改善表达时使用，允许零张；高频模式要求所有对话回复都加入一个匹配情绪的表情，并把它放在最相关的句子或短段落后。智能模式最多保留 3 张，高频模式最多保留 4 张，相同表情可以在正文不同位置重复。
3. `src/index.ts` 用 global 监听跨过运行时 scope filter，以无辅助 `purpose` + 有效系统提示的私有模式标记界定主请求。`src/request-mode.ts` 支持显式 `system` 和 `messages` 中最新非空的官方 system 快照；最新快照无标记即关闭转写，忽略历史模式、空尾节点和用户正文；`src/reactions.ts` 按完整 grapheme cluster 在安全的 `text-delta` 边界精确转写 40 个规范字符与两个明确别名，并跨 block 累计数量。转写前用 `mdast-util-from-markdown` 取得 CommonMark AST 的真实代码、链接和图片节点边界，另行保护裸 HTTP(S) URL；尚未闭合的流式片段由状态扫描器跟踪链接目标的括号层级与 HTML 属性引号，普通方括号在闭合且出现非链接后缀后立即恢复输出，避免提前发出之后需要撤回的内容或无意义地扣住后文。关闭的位置或超额表情保留原字符；未知 Unicode、肤色或性别变体和双冒号文本保持原样，不做近似匹配。模型直出的本插件 Markdown 图片会按标准文件名重新收敛到 catalog 和当前包 URL，未知文件名删除；代码、链接、普通外部图片和转义内容不改写。
4. 转写请求开始时固定行内 `activePack` 与独立大图 `blockPack`，单个表情独占顶层段落时使用大图，其余使用行内图；结果引用当前 Host 的 `/api/dsh-emoji/assets/<pack-id>/<version>/<file>` 绝对 loopback URL，行内包失效时使用内置 `deepseek@8`，独立包失效时关闭大图。
5. `src/packs.ts` 索引内置包和 `$DSH_HOME/emoji-packs/` 用户包；`src/assets.ts` 通过 DSH 的 `webServer` 服务注册路由并只提供索引白名单内的 PNG 和静态 WebP。v0.1 的两段式内置 URL 继续兼容。
6. `src/client/index.ts` 依赖 `dsh-client-ui-plugin-manager` 提供的 keyed `plugins.bundle.config` 插槽，以包名 `dsh-emoji` 注册详情页卡片，并只对 dsh-emoji 路由图片应用可配置的四档行内尺寸；默认 `normal` 为 `1.5em`，基线偏移随档位计算。

## 素材链路

- 原始输入是一张固定 `1254×1254` 的 `8×5` 蓝色正面鲸鱼完整版总览 PNG；SHA-256 记录在 `src/catalog.deepseek.ts` 与 `ASSETS.md`。
- `scripts/slice-deepseek-sheet.py` 按 SHA-256 选择每张图专用的单元格，避开标题和编号，再以颜色种子、连通区域与封闭背景填充提取主体。
- 生成物统一为 40 张 `128×128 RGBA PNG`，ID 与总览图中的 1～40 编号严格一致，不保留旧测试版的编号兼容。侧身蓝鲸系列已从运行时目录和 catalog 删除。
- `package.json#files` 只发布 `assets/emoji/deepseek` 运行时素材，并随包发布 `EMOJI_KEYS.md` 语义契约；Bilibili 素材不进入当前包。
- 用户 ZIP 需声明 `dsh-emoji-core@1`（完整 40 个 key）或 `uniemoji-core@1`（逐图映射），素材不进入 npm 包或 Settings；通过临时目录完整校验后原子安装到 `$DSH_HOME/emoji-packs/<id>/<version>/`。这是插件自有的 feature root；当前 DSH 没有 `pluginDataDir` API，Profile 目录也不承担用户数据。`src/packs.ts` 使用官方 `@deepseek-ai/dsh-home-paths` 的 `resolveDshHome()`，不自行复制 Home 解析规则。`schemaVersion` 与 `keySet` 分别描述技术格式和语义集合。读取已安装的旧内部 manifest 时，缺失 `keySet` 兼容为 core@1，公开上传入口仍严格要求显式声明。移除只隐藏列表并保留版本素材供历史回放。

### 重新生成内置鲸鱼素材

切片脚本依赖 Pillow，只接受已登记 SHA-256 的 `1254×1254`、`8×5` 蓝色正面鲸鱼完整版总览 PNG：

```sh
python3 scripts/slice-deepseek-sheet.py \
  "/absolute/path/to/known-sheet.png" \
  assets/emoji/deepseek \
  --preview /tmp/dsh-emoji-deepseek-preview.png
```

脚本会避开标题和编号、去除白色背景，并输出从 `ds_01` 到 `ds_40` 的 `128×128 RGBA PNG`。源图 SHA-256、素材来源和完整清单见 [ASSETS.md](../ASSETS.md)。

## 配置链路

- `src/settings-model.ts` 定义 Host/Client 共用文档与 RPC 契约，包括关闭、智能、高频三档模式、默认留空的 `customPrompt`、两种展示位置的开关和表情包引用、缺图开关 `hideUnmatched` 和 Host 维护的包目录 `packRevision`；内置英文策略不进入持久化设置。
- `src/index.ts` 暴露 volatile Config，`src/settings.ts` 经 `SettingsForms` 读取和写入 Loader 配置投影，由 ConfigEditor 保存当前 Profile 的覆盖；`src/settings-routes.ts` 注册共享 `/api` 下的 get/save/reset 和包管理 RPC。Connection 统一负责认证、来源检查及请求体限制；wire message 使用英文 canonical 文案，客户端依赖稳定错误码而不是 message。
- `src/client/settings-controller.ts` 管理 revision、草稿、网络竞态和有限错误状态；`locales.ts` 以英文定义完整键集合并检查中文翻译等价，`EmojiSettingsCard.tsx` 的全部可见文案都通过 locale seat 展示。附加提示词留空时保留内置规则，并可把当前 UI locale 的推荐示例一键写入草稿，不自动持久化。
- `loader/volatile-update` 在模式、附加提示词、展示开关、选包或包目录代际变化时触发 `system-prompt/change`；下一次模型请求读取当前配置，无需重载插件。尺寸调整不触发提示词失效。

## 关键验证

- `tests/reactions.spec.ts`：40 项规范 Unicode 映射、两个输入别名、多码点 grapheme、未知变体与双冒号文本保留、模型直出图片的规范化与拒绝、CommonMark 边界、独立段落判断、分档数量上限和无表情行为。
- `tests/request-mode.spec.ts`：有效系统消息、历史快照更新、关闭、空尾节点和显式 system 优先级。
- `tests/settings-routes.spec.ts`：共享 Connection 路由、RPC envelope、endpoint 匹配、取消信号与 disposer。
- `tests/integration.spec.ts`：真实 Cordis、LLM 流、跨 scope/树外模块身份、辅助调用隔离、临时端口素材 URL、设置热更新，以及插件销毁后的路由和命名空间清理。
- `tests/catalog.spec.ts`、`tests/assets.spec.ts`：catalog/磁盘一致性和路由白名单。
- `tests/client.spec.ts`、`tests/settings.spec.ts`：Web 样式、完整双语字典、错误码收敛与设置交互。
- `tests/packs.spec.ts`：官方 DSH Home 路径规则、keySet 上传校验与旧内部 manifest 兼容、ZIP、图片、路径、体积、不可变安装、软移除、重启与磁盘 manifest 安全。
- `tests/package.spec.ts`：Profile Bundle、发布白名单，以及 `EMOJI_KEYS.md` 的 40 个 key 与运行时 catalog 一致性。
- `scripts/release.mjs` 与 `tests/release.spec.ts`：公共无 scope 包的构建、干净工作区、tarball 内容和完整性校验边界。
- `.github/workflows/release.yml`：只接受 annotated tag，并校验其版本和 `main` 历史，通过 npm Trusted Publisher 发布 tarball，再把同一文件附加到 GitHub Release。

完整交付检查：`npm run release:check`；它包含 typecheck、测试、构建、`npm pack`、tarball 内容校验和 `git diff --check`，但不执行任何网络写操作。

## DSH 兼容边界

- 当前开发基线为 `0.3.0-rc.2`；peerDependencies 表达公共模块的部署要求，精确的 devDependencies 固定本地类型检查和测试基线。逐版本兼容状态以 `package.json#dsh.compatibility.dshReleases` 为准，未完成验收的版本保持 `unknown`。构建依赖通过公开 npm 安装，禁止用同级源码 checkout 的 `link:` 依赖冒充兼容性验证。
- `dsh-api-gateway`、`dsh-typert-registry` 与 `dsh-scope` 保持同一精确发行版的公共类型身份；最终兼容性需要构建产物在精确 DSH npm 运行时下完成 Host Boot、Client 设置、素材、真实模型和生命周期验证。
- DSH 再次修改客户端设置包、Cordis 服务名或 Settings 公共类型时，应先更新 peer 范围并重新执行完整交付检查。
