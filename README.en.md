# dsh-emoji

English | [简体中文](README.md)

Add switchable, customizable inline emoji and standalone stickers to DeepSeek Harness responses.

![dsh-emoji whale emoji pack](assets/readme/banner.en.png)

## Preview

![Inline whale emoji in a DSH conversation](assets/readme/chat-preview.en.png)

## Installation

Add the plugin to the Web Profile with the DSH CLI, then restart the Web Host:

```sh
dsh plugin --profile web add dsh-emoji
```

To try a prerelease, replace the package name in the installation command with `dsh-emoji@beta`. A plain `npm install dsh-emoji` only adds the package to the current Node.js project; it does not enable the DSH plugin.

## How it works

- The plugin tells the AI which emoji each active pack supports and replaces characters such as `😊` with the corresponding images without another model call.
- Choose, enable and resize inline emoji and standalone stickers independently. One emoji in its own paragraph uses a sticker; text or multiple emoji in a paragraph use the inline pack. Disabled slots and reactions beyond the limit keep their original characters.
- Missing images keep the original character by default. Enable **Hide unmatched emoji** to omit these reactions and any empty paragraphs they leave behind.
- Rewriting applies only to the 40 canonical Unicode emoji, the common aliases `😄` and `🙂`, and this plugin's images. Other Unicode emoji, code, links, double-colon text, and ordinary Markdown images are left unchanged. The program never guesses the reply's emotion or inserts a fallback image. When multiple images match, the pack default wins; otherwise one is picked at random and saved with the reply.

## Adjusting emoji frequency

After installing the plugin and restarting the Web Host, open **Settings → Emoji** or configure **dsh-emoji** from **Plugins**:

- **Off**: do not prompt for or replace emoji.
- **Smart**: use emoji only when it meaningfully helps express emotion, up to 3 per turn. This is the default.
- **Frequent**: include one fitting custom emoji in every conversational reply and place it after the sentence or short paragraph whose emotion it best matches, up to 4 per turn.

You can also choose an emoji pack, adjust its display size, or use **Additional prompt** to control emoji selection, tone, and usage. Changes apply to the next reply without a restart. The model is responsible for following the selected frequency policy.

## Uploading your own emoji pack

Click **Upload ZIP** in the emoji settings. After upload, select the pack and save; the next model call uses it without a Host restart. Custom packs use the same set of 40 semantic keys as the built-in pack. The AI keeps using the same allowed Unicode emoji while the Host changes only the image.

Two local ZIP formats are supported, with files at the root or in one top-level directory:

- **UniEmoji** (`uniemoji-core@1`): list each image's `id`, `name`, `file` and optional `keys` in `pack.json` under `items`. A `sticker` pack may cover a subset of the keys; unmapped images are never picked automatically. Up to 256 PNG or static WebP images, each at most 1024 pixels per side.
- **Fixed-key packs** (`dsh-emoji-core@1`): the following example uses all 40 PNG files.

```text
my-whale.zip
├── pack.json
└── images/
    ├── happy.png
    ├── sad.png
    ├── thinking.png
    ├── celebrate.png
    └── ...the remaining canonical keys
```

The optional `displayMode` field controls presentation: omit it or use `"inline"` for inline emoji, or use `"block"` for standalone stickers. Standalone stickers appear on their own line. Standalone stickers default to 160px, with 120 / 160 / 200 / 240px options in settings. Inline and standalone sizes are saved separately. Switching packs does not change the presentation mode of historical replies.

Example `pack.json` for a standalone sticker pack:

```json
{
  "schemaVersion": 1,
  "keySet": "dsh-emoji-core@1",
  "id": "my-whale",
  "name": "My Whale Emoji",
  "version": "1.0.0",
  "displayMode": "block"
}
```

`schemaVersion` identifies the technical ZIP format, while `keySet` identifies the semantic set implemented by the images. Fixed-key packs must declare `dsh-emoji-core@1`. See the [core semantic contract](EMOJI_KEYS.md) for the normative meaning, visual guidance, and boundaries of every key.

The 40 filename keys are:

```text
happy, sad, confused, watching, angry, speechless, doge, overloaded,
neutral, laughing, crying, sweating, thinking, okay, nodding, sleeping,
hurt, peeking, approve, heart, shy, star-eyes, laugh-cry, touched,
scared, facepalm, eye-roll, sigh, frustrated, playful, snickering,
sarcastic, cool, celebrate, cheer, thanks, sorry, hug, please, applause
```

In a fixed-key pack, each key must have exactly one matching `.png`. IDs use lowercase letters, digits, and hyphens; versions use SemVer. Content at one `id@version` is immutable, so changes to assets or `displayMode` require a new version. Limits are 20 MiB per ZIP, 80 MiB expanded, 2 MiB per file, and 512 pixels per image dimension. Path traversal, extra files, missing keys, unknown `keySet` values, spoofed formats, and conflicting content are rejected.

User packs live under `$DSH_HOME/emoji-packs/` (default `~/.dsh/emoji-packs/`), while Settings stores an `id@version` for each display mode. **Remove** hides a pack from the selector but intentionally retains its immutable bytes for historical messages. Uploading the exact same ZIP restores that version.

## Compatibility

DSH version range (`engines.dsh`): `^0.1.7-rc.2 || ^0.2.0-rc.2 || ^0.2.2-rc.5 || >=0.3.0-rc.2 <1.0.0-0`. Use Node.js `>=24.9.0` and meet the requirements of your DSH version. The Web Profile supplies the shared runtime. Settings persist in the active Profile's `cordis.patch.yml`, and image packs live in DSH Home. See `dsh.compatibility.dshReleases` in `package.json` for each release's verification status.

## Local development

Development targets DSH `0.3.0-rc.2` and requires Node.js `^24.22.3 || >=26.13.1` and pnpm 11.

```sh
corepack pnpm install
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
npm pack --dry-run
```

## Links

Available on the [dshfind.com](https://dshfind.com) DSH plugin marketplace.
