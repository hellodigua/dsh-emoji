# dsh-emoji

[English](README.en.md) | 简体中文

为 DeepSeek Harness 的回复加入可切换、自定义的行内表情和独立表情包。

![dsh-emoji 蓝鲸表情包](assets/readme/banner.png)

## 效果预览

默认的大肥鱼表情：

![蓝鲸表情在 DSH 对话中的行内显示效果](assets/readme/chat-preview.png)

切换到贴吧表情包后，也能使用同一套语义协议展示贴吧表情：

![贴吧表情在 DSH 对话中的行内显示效果](assets/readme/chat-preview.tieba.png)

上传并切换到 B 站表情包后，也能保留熟悉的社区表达风格：

![B 站表情在 DSH 对话中的行内显示效果](assets/readme/chat-preview.bilibili.png)

同一套语义协议也可用于小红书、抖音、微博等自定义表情包。

## 安装

使用 DSH CLI 把插件加入 Web Profile，然后重启 Web Host：

```sh
dsh plugin --profile web add dsh-emoji
```

如需体验预发布版本，将安装命令中的包名替换为 `dsh-emoji@beta`。普通 `npm install dsh-emoji` 只会把包加入当前 Node.js 项目，不会启用 DSH 插件。

## 工作方式

- 插件按当前表情包告诉 AI 哪些表情能用，再将它选的 `😊` 等字符换成对应图片，无需额外模型调用。
- 行内表情与独立大图可分别开关、选包和调尺寸。单个表情独占一段时使用大图；句中或同段多个表情使用行内图。关闭的位置或超过图片上限时保留原字符。
- 缺图时默认保留原字符。开启「隐藏未匹配的表情」后，插件会省略缺图的表情和它独占的空段。
- 转写只作用于 40 个规范 Unicode 表情、常见别名 `😄`／`🙂` 和本插件图片；其他 Unicode 表情、代码、链接、双冒号文本和普通 Markdown 图片保持原样。程序不会根据正文猜测情绪或自动补图。同一语义有多张图时优先使用包内默认图，否则随机选一张，回放不换图。

## 调整 AI 的表情频率

安装并重启 Web Host 后，打开「设置 → 表情」，也可以从「插件 → dsh-emoji」进入配置：

- `关闭`：不引导或替换表情。
- `智能`：仅在表情确实有助于表达时自然使用，每回合最多 3 张，默认选项。
- `高频`：在所有对话回复中加入一个合适的表情，并放在最能对应当前情绪的句子或短段落后；每回合最多 4 张。

还可以选择表情包、调整显示尺寸，或填写“附加提示词”控制表情的选择、语气和使用场景。保存后从下一次回复生效，无需重启；所选频率策略仍依赖模型遵循提示词。

## 上传自己的表情包

在表情设置中点击“上传 ZIP”。上传成功后选择新表情包并保存，下一次模型调用立即使用，无需重启。自定义包复用内置的 40 个稳定语义 key；AI 仍使用同一组允许的 Unicode 表情，Host 只替换图片，不需要重新理解每套素材的含义。

支持两种本地 ZIP，均可直接包含下列文件或再包一层目录：

- **UniEmoji**（`uniemoji-core@1`）：在 `pack.json` 的 `items` 中逐图声明 `id`、`name`、`file` 和可选的 `keys`。`sticker` 可只覆盖部分语义，无映射的图片不参与自动替换。支持最多 256 张 PNG 或静态 WebP，宽高均不超过 1024 像素。
- **固定语义包**（`dsh-emoji-core@1`）：下面是完整 40 张 PNG 的格式。

```text
my-whale.zip
├── pack.json
└── images/
    ├── happy.png
    ├── sad.png
    ├── thinking.png
    ├── celebrate.png
    └── ...其余标准 key
```

表情包可通过 `displayMode` 声明展示方式：省略或 `inline` 使用行内表情；`block` 用于单独成段的表情，默认显示为 160px。设置页提供 120、160、200、240px 四档，独立于行内尺寸保存。

`pack.json` 格式：

```json
{
  "schemaVersion": 1,
  "keySet": "dsh-emoji-core@1",
  "id": "my-whale",
  "name": "我的鲸鱼表情",
  "version": "1.0.0"
}
```

`schemaVersion` 表示 ZIP 技术格式，`keySet` 表示图片实现的语义集合。固定语义包必须声明 `dsh-emoji-core@1`；每个 key 的准确含义、相近语义边界和绘制建议见 [核心语义契约](EMOJI_KEYS.md)。

40 个文件名 key 是：

```text
happy, sad, confused, watching, angry, speechless, doge, overloaded,
neutral, laughing, crying, sweating, thinking, okay, nodding, sleeping,
hurt, peeking, approve, heart, shy, star-eyes, laugh-cry, touched,
scared, facepalm, eye-roll, sigh, frustrated, playful, snickering,
sarcastic, cool, celebrate, cheer, thanks, sorry, hug, please, applause
```

固定语义包中每个 key 必须且只能提供一个同名 `.png`。`id` 使用小写字母、数字和连字符，`version` 使用 SemVer；同一个 `id@version` 的内容不可覆盖，更新素材时必须提升版本。ZIP 上限 20 MiB，解压后上限 80 MiB，单文件上限 2 MiB，图片宽高均不得超过 512 像素；路径逃逸、额外文件、缺失 key、未知 `keySet`、伪造格式和同版本冲突都会被拒绝。

用户包保存在 `$DSH_HOME/emoji-packs/`（默认 `~/.dsh/emoji-packs/`），Settings 分别保存两种展示方式的 `id@version`。从选择列表“移除”不会物理删除素材字节，因此历史消息里的版本化 URL 仍能回放；重新上传完全相同的 ZIP 可以恢复该版本。

## 兼容性

DSH 版本范围（`engines.dsh`）：`^0.1.7-rc.2 || ^0.2.0-rc.2 || ^0.2.2-rc.5 || >=0.3.0-rc.2 <1.0.0-0`。插件要求 Node.js `>=24.9.0`，同时须满足所用 DSH 版本的要求。Web Profile 提供共享运行时，设置保存在当前 Profile 的 `cordis.patch.yml`，表情素材保存在 DSH Home。各版本验收状态见 `package.json` 的 `dsh.compatibility.dshReleases`。

## 本地开发

本地开发使用 DSH `0.3.0-rc.2`，需要 Node.js `^24.22.3 || >=26.13.1` 和 pnpm 11。

```sh
corepack pnpm install
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
npm pack --dry-run
```

## 友情链接

已加入 [dshfind.com](https://dshfind.com) DSH 插件超市。
