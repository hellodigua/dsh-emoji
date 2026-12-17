import { createReadStream, existsSync, lstatSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import { unzipSync } from "fflate";
import { PNG } from "pngjs";
import { fromMarkdown } from "mdast-util-from-markdown";
import { SettingsConflictError } from "@deepseek-ai/dsh-settings";
import z from "@deepseek-ai/schemastery";
import { clientRequestSchema } from "@deepseek-ai/dsh-client-connection";
//#region src/catalog.deepseek.ts
/** 当前 8×5 完整版总览 PNG 的 SHA-256，用于追溯切片输入。 */
const CATALOG_SOURCE_REVISION = "sha256:3b87fa433ca1ab058a4dcbc020f7e6d8e6c174a1c3587d649a2020544b67e3be";
/** ID 与总览图中的 1～40 编号严格一致。 */
const EMOJIS = [
	{
		id: "deepseek:ds_01",
		platform: "deepseek",
		key: "happy",
		labels: {
			en: "Happy",
			zh: "开心"
		},
		file: "ds_01.png",
		tags: [
			"positive",
			"happy",
			"smiling",
			"friendly"
		],
		keywords: [
			"开心",
			"高兴",
			"微笑",
			"你好",
			"欢迎",
			"愉快"
		]
	},
	{
		id: "deepseek:ds_02",
		platform: "deepseek",
		key: "sad",
		labels: {
			en: "Sad",
			zh: "难过"
		},
		file: "ds_02.png",
		tags: [
			"negative",
			"sad",
			"tearful"
		],
		keywords: [
			"难过",
			"伤心",
			"失落",
			"泪目",
			"不开心"
		]
	},
	{
		id: "deepseek:ds_03",
		platform: "deepseek",
		key: "confused",
		labels: {
			en: "Confused",
			zh: "疑惑"
		},
		file: "ds_03.png",
		tags: [
			"neutral",
			"confused",
			"questioning"
		],
		keywords: [
			"疑惑",
			"问号",
			"不明白",
			"为什么",
			"什么意思"
		]
	},
	{
		id: "deepseek:ds_04",
		platform: "deepseek",
		key: "watching",
		labels: {
			en: "Watching",
			zh: "吃瓜"
		},
		file: "ds_04.png",
		tags: [
			"neutral",
			"humorous",
			"observing"
		],
		keywords: [
			"吃瓜",
			"围观",
			"看戏",
			"前排",
			"发生什么了"
		]
	},
	{
		id: "deepseek:ds_05",
		platform: "deepseek",
		key: "angry",
		labels: {
			en: "Angry",
			zh: "生气"
		},
		file: "ds_05.png",
		tags: [
			"negative",
			"angry",
			"annoyed"
		],
		keywords: [
			"生气",
			"愤怒",
			"不满",
			"恼火",
			"气死了"
		]
	},
	{
		id: "deepseek:ds_06",
		platform: "deepseek",
		key: "speechless",
		labels: {
			en: "Speechless",
			zh: "无语"
		},
		file: "ds_06.png",
		tags: [
			"neutral",
			"speechless",
			"awkward"
		],
		keywords: [
			"无语",
			"沉默",
			"一言难尽",
			"不知道说什么"
		]
	},
	{
		id: "deepseek:ds_07",
		platform: "deepseek",
		key: "doge",
		labels: {
			en: "Doge",
			zh: "狗头"
		},
		file: "ds_07.png",
		tags: [
			"neutral",
			"humorous",
			"sarcastic",
			"playful"
		],
		keywords: [
			"狗头",
			"doge",
			"开玩笑",
			"调侃",
			"你懂的"
		]
	},
	{
		id: "deepseek:ds_08",
		platform: "deepseek",
		key: "overloaded",
		labels: {
			en: "Overloaded",
			zh: "宕机"
		},
		file: "ds_08.png",
		tags: [
			"negative",
			"humorous",
			"crashed",
			"confused"
		],
		keywords: [
			"宕机",
			"崩溃",
			"当机",
			"烧脑",
			"懵了",
			"脑子转不过来"
		]
	},
	{
		id: "deepseek:ds_09",
		platform: "deepseek",
		key: "neutral",
		labels: {
			en: "Neutral",
			zh: "中性"
		},
		file: "ds_09.png",
		tags: [
			"neutral",
			"plain",
			"calm"
		],
		keywords: [
			"中性",
			"平静",
			"默认",
			"普通",
			"没有明显情绪"
		]
	},
	{
		id: "deepseek:ds_10",
		platform: "deepseek",
		key: "laughing",
		labels: {
			en: "Laughing",
			zh: "大笑"
		},
		file: "ds_10.png",
		tags: [
			"positive",
			"humorous",
			"laughing"
		],
		keywords: [
			"大笑",
			"哈哈",
			"笑死",
			"太好笑了",
			"绷不住了"
		]
	},
	{
		id: "deepseek:ds_11",
		platform: "deepseek",
		key: "crying",
		labels: {
			en: "Crying",
			zh: "哭泣"
		},
		file: "ds_11.png",
		tags: [
			"negative",
			"crying",
			"overwhelmed"
		],
		keywords: [
			"哭泣",
			"大哭",
			"呜呜",
			"破防了",
			"忍不住哭"
		]
	},
	{
		id: "deepseek:ds_12",
		platform: "deepseek",
		key: "sweating",
		labels: {
			en: "Sweating",
			zh: "流汗"
		},
		file: "ds_12.png",
		tags: [
			"anxious",
			"awkward",
			"sweating"
		],
		keywords: [
			"流汗",
			"紧张",
			"尴尬",
			"压力",
			"汗流浃背"
		]
	},
	{
		id: "deepseek:ds_13",
		platform: "deepseek",
		key: "thinking",
		labels: {
			en: "Thinking",
			zh: "思考"
		},
		file: "ds_13.png",
		tags: [
			"neutral",
			"thinking",
			"analyzing"
		],
		keywords: [
			"思考",
			"分析",
			"考虑",
			"想想",
			"让我想一下"
		]
	},
	{
		id: "deepseek:ds_14",
		platform: "deepseek",
		key: "okay",
		labels: {
			en: "Okay",
			zh: "OK"
		},
		file: "ds_14.png",
		tags: [
			"positive",
			"approving",
			"agreeing"
		],
		keywords: [
			"OK",
			"好的",
			"收到",
			"没问题",
			"可以",
			"搞定"
		]
	},
	{
		id: "deepseek:ds_15",
		platform: "deepseek",
		key: "nodding",
		labels: {
			en: "Nodding",
			zh: "点头"
		},
		file: "ds_15.png",
		tags: [
			"positive",
			"agreeing",
			"confirming"
		],
		keywords: [
			"点头",
			"同意",
			"确认",
			"明白",
			"认可"
		]
	},
	{
		id: "deepseek:ds_16",
		platform: "deepseek",
		key: "sleeping",
		labels: {
			en: "Sleeping",
			zh: "睡觉"
		},
		file: "ds_16.png",
		tags: [
			"neutral",
			"sleeping",
			"tired"
		],
		keywords: [
			"睡觉",
			"晚安",
			"困了",
			"休息",
			"睡着了"
		]
	},
	{
		id: "deepseek:ds_17",
		platform: "deepseek",
		key: "hurt",
		labels: {
			en: "Hurt",
			zh: "委屈"
		},
		file: "ds_17.png",
		tags: [
			"negative",
			"aggrieved",
			"upset"
		],
		keywords: [
			"委屈",
			"难受",
			"可怜",
			"受伤",
			"不好意思"
		]
	},
	{
		id: "deepseek:ds_18",
		platform: "deepseek",
		key: "peeking",
		labels: {
			en: "Peeking",
			zh: "偷看"
		},
		file: "ds_18.png",
		tags: [
			"neutral",
			"playful",
			"peeking"
		],
		keywords: [
			"偷看",
			"窥屏",
			"悄悄看",
			"暗中观察",
			"路过看看"
		]
	},
	{
		id: "deepseek:ds_19",
		platform: "deepseek",
		key: "approve",
		labels: {
			en: "Approve",
			zh: "赞同"
		},
		file: "ds_19.png",
		tags: [
			"positive",
			"supportive",
			"approving"
		],
		keywords: [
			"赞同",
			"支持",
			"点赞",
			"做得好",
			"干得漂亮",
			"测试通过"
		]
	},
	{
		id: "deepseek:ds_20",
		platform: "deepseek",
		key: "heart",
		labels: {
			en: "Heart",
			zh: "比心"
		},
		file: "ds_20.png",
		tags: [
			"positive",
			"supportive",
			"loving",
			"heart"
		],
		keywords: [
			"比心",
			"爱心",
			"喜欢",
			"支持",
			"爱你",
			"给你一颗心"
		]
	},
	{
		id: "deepseek:ds_21",
		platform: "deepseek",
		key: "shy",
		labels: {
			en: "Shy",
			zh: "害羞"
		},
		file: "ds_21.png",
		tags: [
			"positive",
			"playful",
			"blushing",
			"shy",
			"modest"
		],
		keywords: [
			"害羞",
			"脸红",
			"不好意思",
			"过奖了",
			"腼腆"
		]
	},
	{
		id: "deepseek:ds_22",
		platform: "deepseek",
		key: "star-eyes",
		labels: {
			en: "Star Eyes",
			zh: "星星眼"
		},
		file: "ds_22.png",
		tags: [
			"positive",
			"supportive",
			"star-eyes",
			"admiring",
			"impressed"
		],
		keywords: [
			"星星眼",
			"崇拜",
			"佩服",
			"太强了",
			"大佬",
			"期待"
		]
	},
	{
		id: "deepseek:ds_23",
		platform: "deepseek",
		key: "laugh-cry",
		labels: {
			en: "Laugh Cry",
			zh: "笑哭"
		},
		file: "ds_23.png",
		tags: [
			"positive",
			"humorous",
			"laughing",
			"crying",
			"amused"
		],
		keywords: [
			"笑哭",
			"笑死",
			"笑出眼泪",
			"哈哈哈哈",
			"绷不住了"
		]
	},
	{
		id: "deepseek:ds_24",
		platform: "deepseek",
		key: "touched",
		labels: {
			en: "Touched",
			zh: "感动"
		},
		file: "ds_24.png",
		tags: [
			"positive",
			"moved",
			"tearful",
			"grateful"
		],
		keywords: [
			"感动",
			"泪目",
			"暖心",
			"太好了",
			"谢谢你"
		]
	},
	{
		id: "deepseek:ds_25",
		platform: "deepseek",
		key: "scared",
		labels: {
			en: "Scared",
			zh: "惊恐"
		},
		file: "ds_25.png",
		tags: [
			"negative",
			"scared",
			"shocked",
			"anxious"
		],
		keywords: [
			"惊恐",
			"害怕",
			"吓到了",
			"瑟瑟发抖",
			"什么鬼"
		]
	},
	{
		id: "deepseek:ds_26",
		platform: "deepseek",
		key: "facepalm",
		labels: {
			en: "Facepalm",
			zh: "捂脸"
		},
		file: "ds_26.png",
		tags: [
			"neutral",
			"humorous",
			"facepalm",
			"embarrassed",
			"cringing"
		],
		keywords: [
			"捂脸",
			"尴尬",
			"没眼看",
			"不好意思",
			"太丢脸了"
		]
	},
	{
		id: "deepseek:ds_27",
		platform: "deepseek",
		key: "eye-roll",
		labels: {
			en: "Eye Roll",
			zh: "白眼"
		},
		file: "ds_27.png",
		tags: [
			"negative",
			"sarcastic",
			"eye-roll",
			"dismissive",
			"disdain"
		],
		keywords: [
			"白眼",
			"嫌弃",
			"鄙视",
			"不想理你",
			"服了"
		]
	},
	{
		id: "deepseek:ds_28",
		platform: "deepseek",
		key: "sigh",
		labels: {
			en: "Sigh",
			zh: "叹气"
		},
		file: "ds_28.png",
		tags: [
			"negative",
			"sighing",
			"helpless",
			"resigned",
			"tired"
		],
		keywords: [
			"叹气",
			"无奈",
			"心累",
			"算了",
			"唉",
			"没办法"
		]
	},
	{
		id: "deepseek:ds_29",
		platform: "deepseek",
		key: "frustrated",
		labels: {
			en: "Frustrated",
			zh: "抓狂"
		},
		file: "ds_29.png",
		tags: [
			"negative",
			"frustrated",
			"overwhelmed",
			"angry"
		],
		keywords: [
			"抓狂",
			"崩溃",
			"疯了",
			"受不了了",
			"头大"
		]
	},
	{
		id: "deepseek:ds_30",
		platform: "deepseek",
		key: "playful",
		labels: {
			en: "Playful",
			zh: "调皮"
		},
		file: "ds_30.png",
		tags: [
			"positive",
			"playful",
			"tongue-out",
			"joking",
			"cute"
		],
		keywords: [
			"调皮",
			"吐舌",
			"卖萌",
			"俏皮",
			"略略略"
		]
	},
	{
		id: "deepseek:ds_31",
		platform: "deepseek",
		key: "snickering",
		labels: {
			en: "Snickering",
			zh: "偷笑"
		},
		file: "ds_31.png",
		tags: [
			"positive",
			"humorous",
			"mouth-covered",
			"amused",
			"playful"
		],
		keywords: [
			"偷笑",
			"窃笑",
			"嘿嘿",
			"忍不住笑",
			"暗自高兴"
		]
	},
	{
		id: "deepseek:ds_32",
		platform: "deepseek",
		key: "sarcastic",
		labels: {
			en: "Sarcastic",
			zh: "呵呵"
		},
		file: "ds_32.png",
		tags: [
			"negative",
			"sarcastic",
			"dismissive",
			"passive-aggressive"
		],
		keywords: [
			"呵呵",
			"冷笑",
			"礼貌微笑",
			"看傻子",
			"不想理你"
		]
	},
	{
		id: "deepseek:ds_33",
		platform: "deepseek",
		key: "cool",
		labels: {
			en: "Cool",
			zh: "酷"
		},
		file: "ds_33.png",
		tags: [
			"positive",
			"confident",
			"sunglasses",
			"smug"
		],
		keywords: [
			"酷",
			"墨镜",
			"帅",
			"自信",
			"大佬",
			"cool"
		]
	},
	{
		id: "deepseek:ds_34",
		platform: "deepseek",
		key: "celebrate",
		labels: {
			en: "Celebrate",
			zh: "庆祝"
		},
		file: "ds_34.png",
		tags: [
			"positive",
			"celebrating",
			"excited",
			"joyful"
		],
		keywords: [
			"庆祝",
			"撒花",
			"成功",
			"完成",
			"恭喜",
			"耶"
		]
	},
	{
		id: "deepseek:ds_35",
		platform: "deepseek",
		key: "cheer",
		labels: {
			en: "Cheer",
			zh: "加油"
		},
		file: "ds_35.png",
		tags: [
			"positive",
			"supportive",
			"encouraging",
			"cheering"
		],
		keywords: [
			"加油",
			"打气",
			"鼓励",
			"坚持住",
			"冲呀",
			"你可以的"
		]
	},
	{
		id: "deepseek:ds_36",
		platform: "deepseek",
		key: "thanks",
		labels: {
			en: "Thanks",
			zh: "感谢"
		},
		file: "ds_36.png",
		tags: [
			"positive",
			"grateful",
			"appreciative",
			"friendly"
		],
		keywords: [
			"感谢",
			"谢谢",
			"多谢",
			"辛苦了",
			"感激"
		]
	},
	{
		id: "deepseek:ds_37",
		platform: "deepseek",
		key: "sorry",
		labels: {
			en: "Sorry",
			zh: "抱歉"
		},
		file: "ds_37.png",
		tags: [
			"negative",
			"apologetic",
			"remorseful",
			"embarrassed"
		],
		keywords: [
			"抱歉",
			"对不起",
			"不好意思",
			"我的错",
			"认错"
		]
	},
	{
		id: "deepseek:ds_38",
		platform: "deepseek",
		key: "hug",
		labels: {
			en: "Hug",
			zh: "抱抱"
		},
		file: "ds_38.png",
		tags: [
			"positive",
			"supportive",
			"comforting",
			"hugging"
		],
		keywords: [
			"抱抱",
			"拥抱",
			"安慰",
			"别难过",
			"摸摸头"
		]
	},
	{
		id: "deepseek:ds_39",
		platform: "deepseek",
		key: "please",
		labels: {
			en: "Please",
			zh: "拜托"
		},
		file: "ds_39.png",
		tags: [
			"neutral",
			"pleading",
			"requesting",
			"hopeful"
		],
		keywords: [
			"拜托",
			"求求了",
			"请帮忙",
			"行行好",
			"麻烦了"
		]
	},
	{
		id: "deepseek:ds_40",
		platform: "deepseek",
		key: "applause",
		labels: {
			en: "Applause",
			zh: "鼓掌"
		},
		file: "ds_40.png",
		tags: [
			"positive",
			"applauding",
			"congratulating",
			"supportive"
		],
		keywords: [
			"鼓掌",
			"掌声",
			"拍手",
			"祝贺",
			"太棒了",
			"做得好"
		]
	}
];
//#endregion
//#region src/catalog.ts
const byId = new Map(EMOJIS.map((emoji) => [emoji.id, emoji]));
const byAsset = new Map(EMOJIS.map((emoji) => [`${emoji.platform}/${emoji.file}`, emoji]));
/** 按稳定 id 查找表情。 */
function emojiById(id) {
	return byId.get(id);
}
/** 按平台和发布文件名查找表情。 */
function emojiByAsset(platform, file) {
	return byAsset.get(`${platform}/${file}`);
}
//#endregion
//#region src/pack-model.ts
/** Host 与 Web Client 共用的用户表情包协议。 */
const EMOJI_PACK_SCHEMA_VERSION = 1;
const EMOJI_KEY_SET = "dsh-emoji-core@1";
const UNI_KEY_SET = "uniemoji-core@1";
const BUILTIN_PACK_ID = "deepseek";
const BUILTIN_PACK_VERSION = "8";
const BUILTIN_PACK_REF = `${BUILTIN_PACK_ID}@8`;
const EMOJI_PACK_REF_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}@(?:[0-9]+|(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:(?:0|[1-9][0-9]*)|(?:[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))(?:\.(?:(?:0|[1-9][0-9]*)|(?:[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/;
const MAX_PACK_ARCHIVE_BYTES = 20971520;
const MAX_PACK_EXTRACTED_BYTES = 83886080;
const MAX_PACK_FILE_BYTES = 2097152;
const MAX_PACK_IMAGE_DIMENSION = 512;
const MAX_STICKER_DIMENSION = 1024;
function emojiPackRef(id, version) {
	return `${id}@${version}`;
}
//#endregion
//#region src/stickers.ts
const idPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const keys = new Set(EMOJIS.map((emoji) => emoji.key));
/** 只接收清单里的普通对象。 */
function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** 选用中文或英文名称，不把原始清单传入设置页面。 */
function label(value) {
	if (!record(value)) return;
	for (const name of [value["zh-CN"], value.en]) if (typeof name === "string" && name.trim() && name.length <= 80) return name.trim();
}
/** 解析本地 UniEmoji 图片和候选关系；没有 keys 的图只保留预览。 */
function parseStickerManifest(source, installed = false) {
	const { uuid, author, id, version, displayMode, items, defaults = {} } = source;
	const name = label(installed ? { en: source.name } : source.name);
	const authorId = installed ? author : record(author) ? author.id : void 0;
	if (!name || source.schemaVersion !== 1 || source.keySet !== "uniemoji-core@1" || typeof uuid !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(uuid) || typeof authorId !== "string" || !idPattern.test(authorId) || typeof id !== "string" || !idPattern.test(id) || typeof version !== "string" || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version) || displayMode !== "block" && displayMode !== "inline" || source.kind !== "sticker" && source.kind !== "theme" || !Array.isArray(items) || !items.length || items.length > 256 || !record(defaults)) return;
	const result = [];
	const ids = /* @__PURE__ */ new Set();
	const files = /* @__PURE__ */ new Set();
	const covered = /* @__PURE__ */ new Set();
	for (const entry of items) {
		if (!record(entry)) return;
		const { id, keys: mapped = [] } = entry;
		const file = installed && typeof entry.file === "string" ? "images/" + entry.file : entry.file;
		const name = label(installed ? { en: entry.name } : entry.name);
		if (!name || typeof id !== "string" || !idPattern.test(id) || ids.has(id) || typeof file !== "string" || !/^images\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}\.(?:png|webp)$/.test(file) || files.has(file) || !Array.isArray(mapped) || mapped.some((key) => !keys.has(key)) || new Set(mapped).size !== mapped.length) return;
		ids.add(id);
		files.add(file);
		for (const key of mapped) covered.add(key);
		result.push({
			id,
			name,
			file: file.slice(7),
			keys: mapped
		});
	}
	if (source.kind === "theme" && covered.size !== keys.size) return;
	for (const [key, target] of Object.entries(defaults)) if (!result.some((item) => item.id === target && item.keys.includes(key))) return;
	return {
		schemaVersion: 1,
		keySet: UNI_KEY_SET,
		uuid,
		kind: source.kind,
		author: authorId,
		id,
		version,
		name,
		displayMode,
		items: result,
		defaults
	};
}
/** 在调用宿主完整解码前限制静态 WebP 画布大小。 */
function webpSize(data) {
	if (data.length < 30 || data.toString("ascii", 0, 4) !== "RIFF" || data.readUInt32LE(4) + 8 !== data.length || data.toString("ascii", 8, 12) !== "WEBP") return;
	const type = data.toString("ascii", 12, 16);
	let width, height;
	if (type === "VP8X" && !(data[20] & 2)) {
		width = data.readUIntLE(24, 3) + 1;
		height = data.readUIntLE(27, 3) + 1;
	} else if (type === "VP8L") {
		const bits = data.readUInt32LE(21);
		width = (bits & 16383) + 1;
		height = (bits >>> 14 & 16383) + 1;
	} else if (type === "VP8 ") {
		width = data.readUInt16LE(26) & 16383;
		height = data.readUInt16LE(28) & 16383;
	} else return;
	if (width && height && width <= 1024 && height <= 1024) return {
		width,
		height
	};
}
//#endregion
//#region src/packs.ts
/** 用户表情包的校验、不可变安装、软移除和运行时查询。 */
const INSTALLED_MANIFEST = ".dsh-emoji-pack.json";
const REMOVED_MARKER = ".removed";
const PACK_ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
const PACK_VERSION_PATTERN = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:(?:0|[1-9][0-9]*)|(?:[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))(?:\.(?:(?:0|[1-9][0-9]*)|(?:[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
var EmojiPackError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.code = code;
		this.name = "EmojiPackError";
	}
};
function defaultEmojiPackRoot() {
	return join(resolveDshHome(), "emoji-packs");
}
function safeArchiveName(info) {
	const name = info.name;
	if (name.includes("\0") || name.includes("\\") || name.startsWith("/") || /^[A-Za-z]:/.test(name)) return false;
	const segments = name.split("/").filter(Boolean);
	return segments.length > 0 && segments.every((segment) => segment !== "." && segment !== "..");
}
function ignoredMetadata(path) {
	const segments = path.split("/");
	return segments.includes("__MACOSX") || segments.at(-1) === ".DS_Store";
}
function parseManifest(value) {
	let parsed;
	try {
		parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(value));
	} catch {
		throw new EmojiPackError("pack-invalid", "pack.json must be valid UTF-8 JSON.");
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new EmojiPackError("pack-invalid", "pack.json must contain an object.");
	const candidate = parsed;
	if (candidate.keySet === "uniemoji-core@1" && candidate.id !== "deepseek") {
		const parsed = parseStickerManifest(candidate);
		if (!parsed) throw new EmojiPackError("pack-invalid", "Invalid UniEmoji manifest or image mapping.");
		return parsed;
	}
	if (candidate.schemaVersion !== 1 || candidate.keySet !== "dsh-emoji-core@1" || candidate.displayMode !== void 0 && candidate.displayMode !== "inline" && candidate.displayMode !== "block" || typeof candidate.id !== "string" || !PACK_ID_PATTERN.test(candidate.id) || candidate.id === "deepseek" || typeof candidate.name !== "string" || candidate.name.trim().length === 0 || candidate.name.length > 80 || typeof candidate.version !== "string" || !PACK_VERSION_PATTERN.test(candidate.version)) throw new EmojiPackError("pack-invalid", "pack.json has an invalid schemaVersion, keySet, id, name, or version.");
	return {
		schemaVersion: 1,
		keySet: EMOJI_KEY_SET,
		id: candidate.id,
		name: candidate.name.trim(),
		version: candidate.version,
		displayMode: candidate.displayMode
	};
}
async function inspectImage(file, bytes, limit, validateWebp) {
	const header = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (file.endsWith(".webp")) {
		const size = webpSize(header);
		if (!size || !validateWebp) throw new EmojiPackError("pack-invalid", "Invalid or unsupported WebP.");
		try {
			await validateWebp(bytes);
		} catch {
			throw new EmojiPackError("pack-invalid", "The WebP image could not be decoded.");
		}
		return {
			file,
			mime: "image/webp",
			...size,
			bytes: bytes.byteLength
		};
	}
	if (bytes.byteLength < 33 || !file.endsWith(".png") || !header.subarray(0, 8).equals(Buffer.from([
		137,
		80,
		78,
		71,
		13,
		10,
		26,
		10
	])) || header.toString("ascii", 12, 16) !== "IHDR") throw new EmojiPackError("pack-invalid", `${file} is not a PNG image.`);
	const declaredWidth = header.readUInt32BE(16);
	const declaredHeight = header.readUInt32BE(20);
	if (declaredWidth < 1 || declaredHeight < 1 || declaredWidth > limit || declaredHeight > limit) throw new EmojiPackError("pack-invalid", `${file} is not within ${String(limit)}×${String(limit)}.`);
	let dimensions;
	try {
		const decoded = PNG.sync.read(header, { checkCRC: true });
		dimensions = {
			width: decoded.width,
			height: decoded.height
		};
	} catch {
		throw new EmojiPackError("pack-invalid", `${file} is not a fully decodable PNG image.`);
	}
	if (!file.endsWith(".png") || dimensions.width < 1 || dimensions.height < 1 || dimensions.width > limit || dimensions.height > limit) throw new EmojiPackError("pack-invalid", `${file} is not a valid PNG image within ${String(limit)}×${String(limit)}.`);
	return {
		file,
		mime: "image/png",
		width: dimensions.width,
		height: dimensions.height,
		bytes: bytes.byteLength
	};
}
function commonArchivePrefix(paths) {
	if (paths.includes("pack.json")) return "";
	const candidates = paths.filter((path) => /^[^/]+\/pack\.json$/.test(path));
	if (candidates.length !== 1) throw new EmojiPackError("pack-invalid", "The ZIP must contain pack.json at its root or inside one top-level directory.");
	return dirname(candidates[0]) + "/";
}
async function decodeArchive(archive, validateWebp) {
	if (archive.byteLength === 0 || archive.byteLength > 20971520) throw new EmojiPackError("pack-too-large", `The ZIP must not exceed ${String(MAX_PACK_ARCHIVE_BYTES)} bytes.`);
	let extractedBytes = 0;
	const archivePaths = /* @__PURE__ */ new Set();
	let extracted;
	try {
		extracted = unzipSync(archive, { filter: (info) => {
			if (!safeArchiveName(info)) throw new EmojiPackError("pack-invalid", `Unsafe ZIP path: ${info.name}`);
			const folded = info.name.toLocaleLowerCase("en-US");
			if (archivePaths.has(folded)) throw new EmojiPackError("pack-invalid", `Duplicate ZIP path: ${info.name}`);
			if (archivePaths.size >= 288) throw new EmojiPackError("pack-too-large", "Too many ZIP entries.");
			archivePaths.add(folded);
			if (info.name.endsWith("/") || ignoredMetadata(info.name)) return false;
			if (info.originalSize > 2097152) throw new EmojiPackError("pack-too-large", `${info.name} exceeds the per-file size limit.`);
			extractedBytes += info.originalSize;
			if (extractedBytes > 83886080) throw new EmojiPackError("pack-too-large", "The expanded ZIP exceeds the size limit.");
			return true;
		} });
	} catch (error) {
		if (error instanceof EmojiPackError) throw error;
		throw new EmojiPackError("pack-invalid", `The ZIP could not be decoded: ${String(error)}`);
	}
	const rawPaths = Object.keys(extracted).filter((path) => !ignoredMetadata(path));
	const prefix = commonArchivePrefix(rawPaths);
	const entries = /* @__PURE__ */ new Map();
	for (const rawPath of rawPaths) {
		if (!rawPath.startsWith(prefix)) throw new EmojiPackError("pack-invalid", "The ZIP contains files outside its single package root.");
		const path = rawPath.slice(prefix.length);
		const folded = path.toLocaleLowerCase("en-US");
		if ([...entries.keys()].some((existing) => existing.toLocaleLowerCase("en-US") === folded)) throw new EmojiPackError("pack-invalid", `The ZIP contains a duplicate path: ${path}`);
		entries.set(path, extracted[rawPath]);
	}
	const packJson = entries.get("pack.json");
	if (packJson === void 0) throw new EmojiPackError("pack-invalid", "pack.json is missing.");
	const source = parseManifest(packJson);
	const allowed = /* @__PURE__ */ new Set(["pack.json"]);
	const images = /* @__PURE__ */ new Map();
	const files = Object.create(null);
	const items = source.keySet === "uniemoji-core@1" ? source.items : EMOJIS.map((emoji) => ({
		id: emoji.key,
		file: `${emoji.key}.png`
	}));
	const limit = source.keySet === "uniemoji-core@1" ? MAX_STICKER_DIMENSION : 512;
	for (const { id, file } of items) {
		const path = "images/" + file;
		const bytes = entries.get(path);
		if (!bytes) throw new EmojiPackError("pack-invalid", `Missing file: ${path}.`);
		allowed.add(path);
		images.set(path, bytes);
		files[id] = await inspectImage(file, bytes, limit, validateWebp);
	}
	const extra = [...entries.keys()].find((path) => !allowed.has(path));
	if (extra !== void 0) throw new EmojiPackError("pack-invalid", `Unexpected file in ZIP: ${extra}`);
	return {
		manifest: {
			...source,
			archiveSha256: createHash("sha256").update(archive).digest("hex"),
			files
		},
		images
	};
}
function parseInstalledPack(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
	const candidate = value;
	if (!candidate.id || candidate.id === "deepseek" || typeof candidate.archiveSha256 !== "string" || !/^[a-f0-9]{64}$/.test(candidate.archiveSha256) || !candidate.files || typeof candidate.files !== "object") return;
	if (candidate.keySet === "uniemoji-core@1") {
		const parsed = parseStickerManifest(candidate, true);
		if (!parsed || Object.keys(candidate.files).length !== parsed.items.length) return;
		for (const item of parsed.items) {
			const descriptor = candidate.files[item.id];
			if (!descriptor || descriptor.file !== item.file || !Number.isSafeInteger(descriptor.bytes) || descriptor.bytes < 1 || descriptor.bytes > 2097152) return;
		}
		return {
			...parsed,
			files: candidate.files,
			archiveSha256: candidate.archiveSha256
		};
	}
	if (!(candidate.schemaVersion === 1 && (candidate.displayMode === void 0 || candidate.displayMode === "inline" || candidate.displayMode === "block") && (candidate.keySet === void 0 || candidate.keySet === "dsh-emoji-core@1") && typeof candidate.id === "string" && PACK_ID_PATTERN.test(candidate.id) && typeof candidate.name === "string" && typeof candidate.version === "string" && PACK_VERSION_PATTERN.test(candidate.version) && Object.keys(candidate.files).length === EMOJIS.length && EMOJIS.every((emoji) => {
		const file = candidate.files?.[emoji.key];
		return typeof file === "object" && file !== null && file.file === `${emoji.key}.png` && file.mime === "image/png" && Number.isSafeInteger(file.width) && file.width >= 1 && file.width <= 512 && Number.isSafeInteger(file.height) && file.height >= 1 && file.height <= 512 && Number.isSafeInteger(file.bytes) && file.bytes >= 1 && file.bytes <= 2097152;
	}))) return void 0;
	return {
		...candidate,
		keySet: EMOJI_KEY_SET
	};
}
function builtinPack(root) {
	return {
		schemaVersion: 1,
		keySet: EMOJI_KEY_SET,
		id: BUILTIN_PACK_ID,
		name: "大肥鱼",
		version: "8",
		archiveSha256: "builtin",
		files: Object.fromEntries(EMOJIS.map((emoji) => [emoji.key, {
			file: emoji.file,
			mime: "image/png",
			width: 128,
			height: 128,
			bytes: 0
		}])),
		ref: BUILTIN_PACK_REF,
		root,
		builtIn: true,
		removed: false
	};
}
async function loadInstalledRuntime(packRoot, expectedId, expectedVersion, validateWebp) {
	try {
		const parsed = parseInstalledPack(JSON.parse(await readFile(join(packRoot, INSTALLED_MANIFEST), "utf8")));
		if (parsed === void 0 || expectedId !== void 0 && parsed.id !== expectedId || expectedVersion !== void 0 && parsed.version !== expectedVersion) return void 0;
		if (lstatSync(join(packRoot, "images")).isSymbolicLink()) return void 0;
		const limit = parsed.keySet === "uniemoji-core@1" ? MAX_STICKER_DIMENSION : 512;
		for (const descriptor of Object.values(parsed.files)) {
			const filePath = join(packRoot, "images", descriptor.file);
			const stat = lstatSync(filePath);
			if (!stat.isFile() || stat.size !== descriptor.bytes) return void 0;
			const actual = await inspectImage(descriptor.file, await readFile(filePath), limit, validateWebp);
			if (actual.mime !== descriptor.mime || actual.width !== descriptor.width || actual.height !== descriptor.height || actual.bytes !== descriptor.bytes) return void 0;
		}
		return {
			...parsed,
			ref: emojiPackRef(parsed.id, parsed.version),
			root: packRoot,
			builtIn: false,
			removed: existsSync(join(packRoot, REMOVED_MARKER))
		};
	} catch {
		return;
	}
}
/** 默认内置包与 `$DSH_HOME/emoji-packs` 用户包的内存索引。 */
var EmojiPackStore = class {
	root;
	builtinRoot;
	packs = /* @__PURE__ */ new Map();
	validateWebp;
	constructor(options = {}) {
		this.validateWebp = options.validateWebp;
		this.root = resolve(options.root ?? defaultEmojiPackRoot());
		this.builtinRoot = resolve(options.builtinRoot ?? fileURLToPath(new URL("../assets/emoji/deepseek/", import.meta.url)));
		const builtin = builtinPack(this.builtinRoot);
		this.packs.set(builtin.ref, builtin);
	}
	async initialize() {
		await mkdir(this.root, {
			recursive: true,
			mode: 448
		});
		const ids = await readdir(this.root, { withFileTypes: true });
		for (const idEntry of ids) {
			if (!idEntry.isDirectory() || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(idEntry.name) || idEntry.name === "deepseek") continue;
			const idRoot = join(this.root, idEntry.name);
			for (const versionEntry of await readdir(idRoot, { withFileTypes: true })) {
				if (!versionEntry.isDirectory() || !PACK_VERSION_PATTERN.test(versionEntry.name)) continue;
				const runtime = await loadInstalledRuntime(join(idRoot, versionEntry.name), idEntry.name, versionEntry.name, this.validateWebp);
				if (runtime !== void 0) this.packs.set(runtime.ref, runtime);
			}
		}
	}
	list() {
		return [...this.packs.values()].filter((pack) => !pack.removed).sort((left, right) => Number(right.builtIn) - Number(left.builtIn) || left.name.localeCompare(right.name)).map((pack) => this.summary(pack));
	}
	has(ref) {
		const pack = this.packs.get(ref);
		return pack !== void 0 && !pack.removed;
	}
	summaryByRef(ref) {
		const pack = this.packs.get(ref);
		return pack === void 0 || pack.removed ? void 0 : this.summary(pack);
	}
	summary(pack) {
		return {
			ref: pack.ref,
			id: pack.id,
			name: pack.name,
			version: pack.version,
			displayMode: pack.displayMode ?? "inline",
			builtIn: pack.builtIn,
			emojiCount: Object.keys(pack.files).length,
			previews: pack.keySet === "uniemoji-core@1" ? pack.items.map((item) => ({
				key: item.id,
				label: item.name,
				url: this.assetPath(pack, item.file)
			})) : EMOJIS.map((emoji) => ({
				key: emoji.key,
				label: emoji.labels.en,
				url: this.assetPath(pack, pack.files[emoji.key].file)
			}))
		};
	}
	/** 查询槽位时不组装整套预览。 */
	displayMode(ref) {
		const pack = this.packs.get(ref);
		if (pack && !pack.removed) return pack.displayMode ?? "inline";
	}
	/** 按已校验的清单列出可用语义，不为提示词预选随机图片。 */
	mappedKeys(ref) {
		const pack = this.packs.get(ref);
		if (!pack || pack.removed) return /* @__PURE__ */ new Set();
		return new Set(pack.keySet === "uniemoji-core@1" ? pack.items.flatMap((item) => item.keys) : Object.keys(pack.files));
	}
	assetUrl(ref, emoji) {
		const pack = this.packs.get(ref);
		if (pack === void 0 || pack.removed) return void 0;
		let id = emoji.key;
		if (pack.keySet === "uniemoji-core@1") {
			const choices = pack.items.filter((item) => item.keys.includes(emoji.key));
			if (!choices.length) return void 0;
			id = pack.defaults[emoji.key] ?? choices[Math.floor(Math.random() * choices.length)].id;
		}
		const file = pack.files[id].file;
		if (!pack.builtIn && !existsSync(join(pack.root, "images", file))) return void 0;
		return this.assetPath(pack, file) + (pack.displayMode === "block" ? "#dsh-emoji-block" : "");
	}
	assetPath(pack, file) {
		return `/api/dsh-emoji/assets/${encodeURIComponent(pack.id)}/${encodeURIComponent(pack.version)}/${encodeURIComponent(file)}`;
	}
	resolveAsset(id, version, file) {
		const pack = this.packs.get(emojiPackRef(id, version));
		if (pack === void 0) return void 0;
		const descriptor = Object.values(pack.files).find((candidate) => candidate.file === file);
		if (descriptor === void 0) return void 0;
		const filePath = pack.builtIn ? join(pack.root, descriptor.file) : join(pack.root, "images", descriptor.file);
		try {
			if (!lstatSync(filePath).isFile()) return void 0;
		} catch {
			return;
		}
		return {
			filePath,
			mime: descriptor.mime
		};
	}
	/** 兼容 v0.1 已持久化到历史消息中的 `/deepseek/ds_XX.png` URL。 */
	resolveLegacyAsset(platform, file) {
		if (platform !== "deepseek") return void 0;
		const emoji = EMOJIS.find((entry) => entry.file === file);
		if (emoji === void 0) return void 0;
		return this.resolveAsset(BUILTIN_PACK_ID, "8", emoji.file);
	}
	async installArchive(archive) {
		const decoded = await decodeArchive(archive, this.validateWebp);
		const incoming = decoded.manifest;
		for (const pack of this.packs.values()) {
			if (pack.keySet !== "uniemoji-core@1" && incoming.keySet !== "uniemoji-core@1") continue;
			const sameId = pack.id === incoming.id;
			const sameUuid = pack.keySet === "uniemoji-core@1" && incoming.keySet === "uniemoji-core@1" && pack.uuid === incoming.uuid;
			if (sameId !== sameUuid || sameUuid && pack.author !== incoming.author) throw new EmojiPackError("pack-conflict", "Conflicting pack identity.");
		}
		const ref = emojiPackRef(decoded.manifest.id, decoded.manifest.version);
		const existing = this.packs.get(ref);
		if (existing !== void 0) {
			if (existing.archiveSha256 !== decoded.manifest.archiveSha256) throw new EmojiPackError("pack-conflict", `Pack ${ref} already exists with different content.`);
			if (existing.removed) {
				try {
					await unlink(join(existing.root, REMOVED_MARKER));
				} catch (error) {
					if (error.code !== "ENOENT") throw new EmojiPackError("pack-write-failed", `Pack ${ref} could not be restored: ${String(error)}`);
				}
				existing.removed = false;
			}
			return this.summary(existing);
		}
		const idRoot = join(this.root, decoded.manifest.id);
		const finalRoot = join(idRoot, decoded.manifest.version);
		const tempRoot = join(idRoot, `.install-${process.pid}-${randomUUID()}`);
		try {
			await mkdir(join(tempRoot, "images"), {
				recursive: true,
				mode: 448
			});
			for (const [path, bytes] of decoded.images) {
				const filename = path.slice(7);
				await writeFile(join(tempRoot, "images", filename), bytes, {
					flag: "wx",
					mode: 384
				});
			}
			await writeFile(join(tempRoot, INSTALLED_MANIFEST), `${JSON.stringify(decoded.manifest, null, 2)}\n`, {
				flag: "wx",
				mode: 384
			});
			await mkdir(idRoot, {
				recursive: true,
				mode: 448
			});
			await rename(tempRoot, finalRoot);
		} catch (error) {
			await rm(tempRoot, {
				recursive: true,
				force: true
			});
			if (["EEXIST", "ENOTEMPTY"].includes(error.code ?? "")) {
				const raced = await loadInstalledRuntime(finalRoot, decoded.manifest.id, decoded.manifest.version, this.validateWebp);
				if (raced?.archiveSha256 === decoded.manifest.archiveSha256) {
					this.packs.set(ref, raced);
					return this.summary(raced);
				}
				throw new EmojiPackError("pack-conflict", `Pack ${ref} already exists with different content.`);
			}
			if (error instanceof EmojiPackError) throw error;
			throw new EmojiPackError("pack-write-failed", `Pack ${ref} could not be installed: ${String(error)}`);
		}
		const runtime = {
			...decoded.manifest,
			ref,
			root: finalRoot,
			builtIn: false,
			removed: false
		};
		this.packs.set(ref, runtime);
		return this.summary(runtime);
	}
	async installBase64(value) {
		if (typeof value !== "string" || value.length === 0 || value.length > Math.ceil(20971520 / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new EmojiPackError("pack-invalid", "The upload is not canonical base64 ZIP data.");
		const archive = Buffer.from(value, "base64");
		if (archive.toString("base64") !== value) throw new EmojiPackError("pack-invalid", "The upload is not canonical base64 ZIP data.");
		return await this.installArchive(archive);
	}
	/**
	* 从选择列表移除用户包，但保留不可变素材文件，保证已有消息中的 URL 可继续回放。
	*/
	async remove(ref, ...activeRefs) {
		const pack = this.packs.get(ref);
		if (pack === void 0 || pack.removed) throw new EmojiPackError("pack-not-found", `Pack ${ref} was not found.`);
		if (pack.builtIn) throw new EmojiPackError("pack-invalid", "The built-in pack cannot be removed.");
		if (activeRefs.includes(ref)) throw new EmojiPackError("pack-active", "The active pack cannot be removed.");
		try {
			await writeFile(join(pack.root, REMOVED_MARKER), "retained for historical message assets\n", {
				flag: "wx",
				mode: 384
			});
			pack.removed = true;
		} catch (error) {
			if (error.code === "EEXIST") {
				pack.removed = true;
				return;
			}
			throw new EmojiPackError("pack-write-failed", `Pack ${ref} could not be removed: ${String(error)}`);
		}
	}
};
//#endregion
//#region src/assets.ts
const EMOJI_API_ROOT = "/api/dsh-emoji/assets";
function notFound(response) {
	response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
	response.end("not found");
}
/**
* 服务一张运行时表情包白名单内的图片；非法编码、额外路径段和缺失文件统一返回 404。
* @returns true 表示 URL 属于本插件路由前缀并已完成响应。
*/
function handleEmojiAssetRequest(request, response, packs = new EmojiPackStore()) {
	const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
	if (pathname !== "/api/dsh-emoji/assets" && !pathname.startsWith(`/api/dsh-emoji/assets/`)) return false;
	const encodedSegments = pathname.slice(22).split("/");
	if (encodedSegments.length !== 2 && encodedSegments.length !== 3) {
		notFound(response);
		return true;
	}
	let segments;
	try {
		segments = encodedSegments.map((segment) => decodeURIComponent(segment));
	} catch {
		notFound(response);
		return true;
	}
	const resolved = segments.length === 2 ? packs.resolveLegacyAsset(segments[0], segments[1]) : packs.resolveAsset(segments[0], segments[1], segments[2]);
	if (resolved === void 0 || !existsSync(resolved.filePath)) {
		notFound(response);
		return true;
	}
	const stream = createReadStream(resolved.filePath);
	stream.on("error", () => {
		if (!response.headersSent) {
			notFound(response);
			return;
		}
		response.end();
	});
	response.writeHead(200, {
		"content-type": resolved.mime,
		"cache-control": "public, max-age=86400, immutable"
	});
	stream.pipe(response);
	return true;
}
//#endregion
//#region src/reaction-emoji.ts
/**
* AI 可直接使用的 40 个规范 Unicode 表情。
*
* key 仍是表情包文件与路由的内部稳定协议；模型只看到右侧 Unicode 字符。
* 每个字符必须唯一对应一个 key，避免 Host 在转写时猜测情绪。
*/
const CANONICAL_REACTION_EMOJI_BY_KEY = Object.freeze({
	happy: "😊",
	sad: "😢",
	confused: "😕",
	watching: "👀",
	angry: "😠",
	speechless: "😑",
	doge: "😉",
	overloaded: "😵‍💫",
	neutral: "😐",
	laughing: "😆",
	crying: "😭",
	sweating: "😅",
	thinking: "🤔",
	okay: "👌",
	nodding: "🙂‍↕️",
	sleeping: "😴",
	hurt: "🥺",
	peeking: "🫣",
	approve: "👍",
	heart: "🫶",
	shy: "😳",
	"star-eyes": "🤩",
	"laugh-cry": "😂",
	touched: "🥹",
	scared: "😱",
	facepalm: "🤦",
	"eye-roll": "🙄",
	sigh: "😮‍💨",
	frustrated: "😫",
	playful: "😜",
	snickering: "🤭",
	sarcastic: "😏",
	cool: "😎",
	celebrate: "🎉",
	cheer: "💪",
	thanks: "🙏",
	sorry: "🙇",
	hug: "🤗",
	please: "🤲",
	applause: "👏"
});
/** 供 system prompt 和测试使用的规范 Unicode 表情目录。 */
const CANONICAL_REACTION_EMOJIS = Object.freeze(EMOJIS.map((emoji) => ({
	emoji: CANONICAL_REACTION_EMOJI_BY_KEY[emoji.key],
	catalog: emoji
})));
/** 常见模型输出的输入别名；不新增内部 key，也不改变持久化图片 alt。 */
const REACTION_EMOJI_ALIASES = Object.freeze([{
	emoji: "😄",
	key: "laughing"
}, {
	emoji: "🙂",
	key: "happy"
}]);
const catalogByKey = new Map(EMOJIS.map((emoji) => [emoji.key, emoji]));
/** Host 与 system prompt 接受的全部字面 Unicode 表情。 */
const ACCEPTED_REACTION_EMOJIS = Object.freeze([...CANONICAL_REACTION_EMOJIS, ...REACTION_EMOJI_ALIASES.map(({ emoji, key }) => {
	const catalog = catalogByKey.get(key);
	if (catalog === void 0) throw new Error(`dsh-emoji: alias points to missing key ${key}`);
	return {
		emoji,
		catalog
	};
})]);
const catalogByUnicode = new Map(ACCEPTED_REACTION_EMOJIS.map(({ emoji, catalog }) => [emoji, catalog]));
/** 按规范 Unicode 或明确输入别名查找内部 catalog；未知字符不做近似匹配。 */
function catalogEmojiByUnicode(emoji) {
	return catalogByUnicode.get(emoji);
}
/** 按内部 catalog 条目取得持久化到消息 alt 文本的规范 Unicode 表情。 */
function canonicalReactionEmoji(emoji) {
	const unicode = CANONICAL_REACTION_EMOJI_BY_KEY[emoji.key];
	if (unicode === void 0) throw new Error(`dsh-emoji: missing canonical Unicode mapping for ${emoji.key}`);
	return unicode;
}
//#endregion
//#region src/reactions.ts
/** System prompt 内用于把一次请求绑定到确定频率策略的稳定前缀。 */
const REACTION_PROMPT_PREFIX = "[dsh-inline-reaction:mode=";
const emojiByAssetFile = new Map(EMOJIS.flatMap((emoji) => [[`${emoji.key}.png`, emoji], [emoji.file, emoji]]));
const graphemeSegmenter = new Intl.Segmenter(void 0, { granularity: "grapheme" });
const meaningfulTextPattern = /[\p{L}\p{N}]/u;
function noteMeaningfulText(state, text) {
	if (meaningfulTextPattern.test(text)) state.hasMeaningfulTextSinceEmoji = true;
}
/** 识别模型从上下文模仿并直接拼出的本插件 Markdown 图片。 */
function directEmojiImageAt(text, index) {
	if (!text.startsWith("![", index)) return void 0;
	const destinationStart = text.indexOf("](", index + 2);
	if (destinationStart === -1) return void 0;
	const imageEnd = text.indexOf(")", destinationStart + 2);
	if (imageEnd === -1) return void 0;
	const rawDestination = text.slice(destinationStart + 2, imageEnd).trim();
	const destination = rawDestination.startsWith("<") && rawDestination.endsWith(">") ? rawDestination.slice(1, -1) : rawDestination;
	let url;
	try {
		url = new URL(destination, "http://localhost");
	} catch {
		return;
	}
	if (!url.pathname.startsWith("/api/dsh-emoji/assets/")) return void 0;
	const encodedFile = url.pathname.split("/").at(-1);
	if (encodedFile === void 0) return { end: imageEnd + 1 };
	let file;
	try {
		file = decodeURIComponent(encodedFile);
	} catch {
		return { end: imageEnd + 1 };
	}
	const emoji = catalogEmojiByUnicode(text.slice(index + 2, destinationStart)) ?? emojiByAssetFile.get(file) ?? emojiByAssetFile.get(file.replaceAll("_", "-"));
	return {
		end: imageEnd + 1,
		emoji
	};
}
/** 只把顶层独占一段的单个表情交给大图槽；列表、引用和同段换行仍用行内。 */
function standaloneReactions(text, root, streaming) {
	const positions = /* @__PURE__ */ new Set();
	for (const paragraph of root.children ?? []) {
		const start = paragraph.position?.start.offset;
		const end = paragraph.position?.end.offset;
		if (paragraph.type !== "paragraph" || start === void 0 || end === void 0) continue;
		const raw = text.slice(start, end).trimEnd();
		const direct = directEmojiImageAt(raw, 0);
		if (!catalogEmojiByUnicode(raw) && !(direct?.emoji && direct.end === raw.length)) continue;
		if (streaming && !text.slice(end).trim()) {
			if (!/(?:\r?\n)[ \t]*\r?\n/u.test(text.slice(end))) return {
				positions,
				pending: start
			};
		}
		positions.add(start);
	}
	return { positions };
}
function isEscaped(text, index) {
	let slashes = 0;
	for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor -= 1) slashes += 1;
	return slashes % 2 === 1;
}
const protectedMarkdownTypes = /* @__PURE__ */ new Set([
	"code",
	"definition",
	"html",
	"imageReference",
	"inlineCode",
	"link",
	"linkReference"
]);
/** 使用 CommonMark AST 的真实节点边界，避免把普通方括号或段落缩进误判为链接/代码。 */
function markdownProtectedRanges(text, root = fromMarkdown(text)) {
	const ranges = [];
	const visit = (node) => {
		const start = node.position?.start.offset;
		const end = node.position?.end.offset;
		const isExternalImage = node.type === "image" && start !== void 0 && directEmojiImageAt(text, start) === void 0;
		if ((protectedMarkdownTypes.has(node.type) || isExternalImage) && start !== void 0 && end !== void 0) {
			ranges.push({
				start,
				end
			});
			return;
		}
		for (const child of node.children ?? []) visit(child);
	};
	visit(root);
	ranges.sort((left, right) => left.start - right.start || left.end - right.end);
	const merged = [];
	for (const range of ranges) {
		const previous = merged.at(-1);
		if (previous === void 0 || range.start > previous.end) {
			merged.push(range);
			continue;
		}
		if (range.end > previous.end) merged[merged.length - 1] = {
			start: previous.start,
			end: range.end
		};
	}
	return merged;
}
/** CommonMark 不识别裸 URL；这里只补足 HTTP(S) 的不可转写范围。 */
function rawUrlEndAt(text, index) {
	const prefix = text.slice(index, index + 8).toLowerCase();
	if (!prefix.startsWith("http://") && !prefix.startsWith("https://")) return void 0;
	let end = index;
	while (end < text.length && !/[\s<>]/u.test(text[end] ?? "")) end += 1;
	return end;
}
function graphemesByStart(text) {
	return new Map([...graphemeSegmenter.segment(text)].map((part) => [part.index, part.segment]));
}
function rewritePlainText(text, state, options, protectedRanges, standalone, cache) {
	let output = "";
	let rangeIndex = 0;
	let removedInlineEmoji = false;
	const graphemes = graphemesByStart(text);
	for (let index = 0; index < text.length;) {
		while ((protectedRanges[rangeIndex]?.end ?? Number.POSITIVE_INFINITY) <= index) rangeIndex += 1;
		const protectedRange = protectedRanges[rangeIndex];
		if (protectedRange?.start === index) {
			const protectedText = text.slice(protectedRange.start, protectedRange.end);
			output += protectedText;
			noteMeaningfulText(state, protectedText);
			removedInlineEmoji = false;
			index = protectedRange.end;
			continue;
		}
		const directImage = isEscaped(text, index) ? void 0 : directEmojiImageAt(text, index);
		const rawUrlEnd = isEscaped(text, index) ? void 0 : rawUrlEndAt(text, index);
		if (rawUrlEnd !== void 0) {
			const rawUrl = text.slice(index, rawUrlEnd);
			output += rawUrl;
			noteMeaningfulText(state, rawUrl);
			removedInlineEmoji = false;
			index = rawUrlEnd;
			continue;
		}
		const grapheme = graphemes.get(index) ?? text[index] ?? "";
		const emoji = directImage ? directImage.emoji : isEscaped(text, index) ? void 0 : catalogEmojiByUnicode(grapheme);
		if (emoji || directImage) {
			const placement = standalone?.has(index) ? "block" : "inline";
			const allowed = state.count < state.limit && (standalone !== void 0 || state.hasMeaningfulTextSinceEmoji);
			let url;
			if (emoji && allowed) {
				const key = `${index}:${placement}:${emoji.key}`;
				if (!cache || !cache.has(key)) {
					url = options.imageUrl(emoji, placement);
					cache?.set(key, url);
				} else url = cache.get(key);
			}
			const next = directImage?.end ?? index + grapheme.length;
			if (emoji && url) {
				state.count += 1;
				state.hasMeaningfulTextSinceEmoji = false;
				output += `![${canonicalReactionEmoji(emoji)}](${url})`;
				removedInlineEmoji = false;
			} else if (emoji && allowed && options.hideUnmatched?.(placement)) {
				const rest = text.slice(next);
				if (placement === "block") {
					output = output.replace(/[ \t]+$/u, "");
					index = next + (/^(?:[ \t]*\r?\n)+/u.exec(rest)?.[0].length ?? 0);
					if (!text.slice(index).trim()) {
						output = output.trimEnd();
						index = text.length;
					}
				} else {
					if (!rest || /^[\s.,!?;:，。！？；：]/u.test(rest)) output = output.replace(/[ \t]+$/u, "");
					index = next;
					if (!output || output.endsWith("\n")) index += /^[ \t]+/u.exec(rest)?.[0].length ?? 0;
				}
				continue;
			} else if (emoji && standalone) {
				output += directImage ? canonicalReactionEmoji(emoji) : grapheme;
				removedInlineEmoji = false;
			} else {
				output = output.replace(/[ \t]+$/u, "");
				removedInlineEmoji = true;
			}
			index = next;
			continue;
		}
		if (removedInlineEmoji && /[ \t]/u.test(grapheme)) {
			if (output.length === 0 || /\s$/u.test(output) || !state.hasMeaningfulTextSinceEmoji) {
				index += grapheme.length;
				continue;
			}
		}
		output += grapheme;
		noteMeaningfulText(state, grapheme);
		removedInlineEmoji = false;
		index += grapheme.length;
	}
	return output;
}
function cloneRewriteState(state) {
	return {
		count: state.count,
		limit: state.limit,
		hasMeaningfulTextSinceEmoji: state.hasMeaningfulTextSinceEmoji
	};
}
function rewriteTextFromState(text, initialState, options, cache, streaming = false) {
	const state = cloneRewriteState(initialState);
	const root = fromMarkdown(text);
	const ranges = markdownProtectedRanges(text, root);
	const paragraphs = options.paragraphLayout ? standaloneReactions(text, root, streaming) : void 0;
	const end = streaming ? Math.min(stableReactionPrefixEnd(text, ranges), paragraphs?.pending ?? text.length) : text.length;
	const stable = text.slice(0, end);
	const rewritten = rewritePlainText(stable, state, options, end === text.length ? ranges : markdownProtectedRanges(stable), paragraphs?.positions, cache);
	return {
		text: streaming && options.hideUnmatched ? rewritten.trimEnd() : rewritten,
		state
	};
}
function rangeContaining(ranges, index) {
	return ranges.find((range) => range.start <= index && index < range.end);
}
function directEmojiImageRanges(text) {
	const ranges = [];
	for (let index = 0; index < text.length;) {
		const directImage = isEscaped(text, index) ? void 0 : directEmojiImageAt(text, index);
		if (directImage === void 0) {
			index += 1;
			continue;
		}
		ranges.push({
			start: index,
			end: directImage.end
		});
		index = directImage.end;
	}
	return ranges;
}
function rawUrlRanges(text) {
	const ranges = [];
	for (let index = 0; index < text.length;) {
		const end = isEscaped(text, index) ? void 0 : rawUrlEndAt(text, index);
		if (end === void 0) {
			index += 1;
			continue;
		}
		ranges.push({
			start: index,
			end
		});
		index = end;
	}
	return ranges;
}
function isPotentialReactionEmoji(grapheme) {
	return ACCEPTED_REACTION_EMOJIS.some(({ emoji }) => emoji.startsWith(grapheme));
}
function canOpenMarkdownAngle(text, index) {
	return /[A-Za-z!/?]/u.test(text[index + 1] ?? "");
}
/**
* 方括号中的表情到达时，闭合符可能已经位于同一个或后续 delta 中。
* 只有闭合后仍可能立即形成链接、引用或定义时才继续暂存；普通正文后缀
* 已经出现后，继续等待只会把整段回复无意义地扣到 block-end。
*/
function squareContainerRemainsUnsettled(text, index, initialDepth, settledRanges) {
	let depth = initialDepth;
	for (let cursor = index; cursor < text.length; cursor += 1) {
		const settled = rangeContaining(settledRanges, cursor);
		if (settled !== void 0) {
			cursor = settled.end - 1;
			continue;
		}
		if (isEscaped(text, cursor)) continue;
		const character = text[cursor];
		if (character === "[") {
			depth += 1;
			continue;
		}
		if (character !== "]") continue;
		depth -= 1;
		if (depth > 0) continue;
		const next = text[cursor + 1];
		return next === void 0 || next === "(" || next === "[" || next === ":";
	}
	return true;
}
/**
* 判断一个当前看似普通文本的表情，是否仍可能被后续字符包进 Markdown 容器。
* 已经完整解析的代码、链接、图片和裸 URL 会由调用方先排除；这里只保守处理
* 尚未闭合的方括号、反引号、HTML/自动链接尖括号与链接目标。
*/
function hasUnsettledMarkdownBefore(text, index, settledRanges) {
	let squareDepth = 0;
	let openBacktickRun;
	let angleOpen = false;
	let angleQuote;
	let angleCanOpenQuote = false;
	let linkDestinationDepth = 0;
	let linkDestinationQuote;
	let linkDestinationAngle = false;
	let linkDestinationAtStart = false;
	let linkDestinationCanOpenTitle = false;
	let canOpenLinkDestination = false;
	let cursor = 0;
	while (cursor < index) {
		const settled = rangeContaining(settledRanges, cursor);
		if (settled !== void 0) {
			cursor = settled.end;
			canOpenLinkDestination = false;
			continue;
		}
		if (isEscaped(text, cursor)) {
			cursor += 1;
			canOpenLinkDestination = false;
			continue;
		}
		const character = text[cursor];
		if (linkDestinationDepth > 0) {
			if (linkDestinationAngle) {
				if (character === ">") linkDestinationAngle = false;
			} else if (linkDestinationQuote !== void 0) {
				if (character === linkDestinationQuote) linkDestinationQuote = void 0;
			} else if ((character === "\"" || character === "'") && linkDestinationCanOpenTitle) {
				linkDestinationQuote = character;
				linkDestinationCanOpenTitle = false;
			} else if (character === "<" && linkDestinationDepth === 1 && linkDestinationAtStart) {
				linkDestinationAngle = true;
				linkDestinationAtStart = false;
				linkDestinationCanOpenTitle = false;
			} else if (character === "(") {
				linkDestinationDepth += 1;
				linkDestinationAtStart = false;
				linkDestinationCanOpenTitle = false;
			} else if (character === ")") {
				linkDestinationDepth -= 1;
				linkDestinationAtStart = false;
				linkDestinationCanOpenTitle = false;
			} else if (/\s/u.test(character ?? "")) linkDestinationCanOpenTitle = true;
			else {
				linkDestinationAtStart = false;
				linkDestinationCanOpenTitle = false;
			}
			cursor += 1;
			continue;
		}
		if (angleOpen) {
			if (angleQuote !== void 0) {
				if (character === angleQuote) angleQuote = void 0;
			} else if ((character === "\"" || character === "'") && angleCanOpenQuote) {
				angleQuote = character;
				angleCanOpenQuote = false;
			} else if (character === "=") angleCanOpenQuote = true;
			else if (character === ">") {
				angleOpen = false;
				angleCanOpenQuote = false;
			} else if (!/\s/u.test(character ?? "")) angleCanOpenQuote = false;
			cursor += 1;
			canOpenLinkDestination = false;
			continue;
		}
		if (character === "`") {
			let end = cursor + 1;
			while (text[end] === "`") end += 1;
			const runLength = end - cursor;
			if (openBacktickRun === void 0) openBacktickRun = runLength;
			else if (openBacktickRun === runLength) openBacktickRun = void 0;
			cursor = end;
			canOpenLinkDestination = false;
			continue;
		}
		if (openBacktickRun !== void 0) {
			cursor += 1;
			canOpenLinkDestination = false;
			continue;
		}
		if (character === "(" && canOpenLinkDestination) {
			linkDestinationDepth = 1;
			linkDestinationAtStart = true;
			linkDestinationCanOpenTitle = false;
			canOpenLinkDestination = false;
		} else if (character === "[") {
			squareDepth += 1;
			canOpenLinkDestination = false;
		} else if (character === "]" && squareDepth > 0) {
			squareDepth -= 1;
			canOpenLinkDestination = squareDepth === 0;
		} else if (character === "<") {
			angleOpen = canOpenMarkdownAngle(text, cursor);
			angleCanOpenQuote = false;
			canOpenLinkDestination = false;
		} else canOpenLinkDestination = false;
		cursor += 1;
	}
	return squareDepth > 0 && squareContainerRemainsUnsettled(text, index, squareDepth, settledRanges) || openBacktickRun !== void 0 || angleOpen || linkDestinationDepth > 0;
}
function imageLabelEnd(text, imageStart) {
	let depth = 1;
	let openBacktickRun;
	let angleOpen = false;
	for (let cursor = imageStart + 2; cursor < text.length;) {
		if (isEscaped(text, cursor)) {
			cursor += 1;
			continue;
		}
		const character = text[cursor];
		if (character === "`" && !angleOpen) {
			let end = cursor + 1;
			while (text[end] === "`") end += 1;
			const runLength = end - cursor;
			if (openBacktickRun === void 0) openBacktickRun = runLength;
			else if (openBacktickRun === runLength) openBacktickRun = void 0;
			cursor = end;
			continue;
		}
		if (openBacktickRun !== void 0) {
			cursor += 1;
			continue;
		}
		if (character === "<") angleOpen = true;
		else if (character === ">" && angleOpen) angleOpen = false;
		else if (!angleOpen && character === "[") depth += 1;
		else if (!angleOpen && character === "]") {
			depth -= 1;
			if (depth === 0) return cursor;
		}
		cursor += 1;
	}
}
/** 未闭合图片可能稍后变成本插件直链，必须从 `!` 起暂存，避免先渲染旧素材。 */
function incompleteImageStart(text, stableEnd, protectedRanges, directRanges) {
	for (let index = 0; index < stableEnd; index += 1) {
		if (text[index] !== "!" || isEscaped(text, index)) continue;
		const next = text[index + 1];
		if (next === void 0) return index;
		if (next !== "[") continue;
		if (rangeContaining(protectedRanges, index) !== void 0) continue;
		const direct = directRanges.find((range) => range.start === index);
		if (direct !== void 0) {
			if (direct.end > stableEnd) return index;
			continue;
		}
		const labelEnd = imageLabelEnd(text, index);
		if (labelEnd === void 0) return index;
		const afterLabel = text[labelEnd + 1];
		if (afterLabel === void 0 || afterLabel === "(") return index;
	}
}
/**
* 返回可以不可逆地追加到客户端的原文前缀。
* 末尾可能继续吸收 VS、肤色或 ZWJ 的 grapheme，以及 Markdown 语境仍未决的
* 受控表情都留在 Host；它们不会以原生 emoji 短暂出现在页面上。
*/
function stableReactionPrefixEnd(text, protectedRanges) {
	const graphemes = [...graphemeSegmenter.segment(text)];
	const last = graphemes.at(-1);
	if (last === void 0) return 0;
	let stableEnd = text.length;
	if (isPotentialReactionEmoji(last.segment)) stableEnd = last.index;
	while (stableEnd > 0 && /[ \t]/u.test(text[stableEnd - 1] ?? "")) stableEnd -= 1;
	if (stableEnd === 0) return 0;
	const directRanges = directEmojiImageRanges(text);
	const urlRanges = rawUrlRanges(text);
	const settledRanges = [
		...protectedRanges,
		...directRanges,
		...urlRanges
	].filter((range) => range.end <= stableEnd).sort((left, right) => left.start - right.start || left.end - right.end);
	const unsettledImage = incompleteImageStart(text, stableEnd, protectedRanges, directRanges);
	if (unsettledImage !== void 0) stableEnd = Math.min(stableEnd, unsettledImage);
	for (const part of graphemes) {
		if (part.index >= stableEnd) break;
		if (catalogEmojiByUnicode(part.segment) === void 0 || isEscaped(text, part.index)) continue;
		const protectedRange = rangeContaining(protectedRanges, part.index);
		if (protectedRange !== void 0) {
			if (protectedRange.end > stableEnd) return part.index;
			continue;
		}
		const directRange = rangeContaining(directRanges, part.index);
		if (directRange !== void 0) {
			if (directRange.end > stableEnd) return part.index;
			continue;
		}
		if (rangeContaining(urlRanges, part.index) !== void 0) continue;
		if (hasUnsettledMarkdownBefore(text, part.index, settledRanges)) return part.index;
	}
	return stableEnd;
}
/**
* 只在 Markdown 普通文本中转写明确允许的 Unicode 表情，并收敛模型直出的本插件图片。
* 未知 Unicode 表情和双冒号 `::key::` 文本保持原样，不做情绪推断或近似转换。
*/
function rewriteReactionEmojiWithLimit(text, imageUrl, maxEmojis = 3, initialEmojiCount = 0) {
	const state = {
		count: Math.max(0, initialEmojiCount),
		limit: Math.max(0, maxEmojis),
		hasMeaningfulTextSinceEmoji: initialEmojiCount === 0
	};
	return {
		text: rewritePlainText(text, state, { imageUrl }, markdownProtectedRanges(text)),
		emojiCount: state.count
	};
}
/** 从一次请求的 system prompt 中读取与该请求绑定的表情模式。 */
function reactionModeFromPrompt(system) {
	if (system === void 0) return void 0;
	return /\[dsh-inline-reaction:mode=(auto|frequent)\]/.exec(system)?.[1];
}
/** 包装一次模型流，在安全边界内增量转写受控 Unicode 表情。 */
async function* rewriteReactionStream(source, options) {
	const maxEmojis = options.maxEmojis ?? 3;
	let state = {
		count: 0,
		limit: Math.max(0, maxEmojis),
		hasMeaningfulTextSinceEmoji: true
	};
	const textBlocks = /* @__PURE__ */ new Map();
	const openTextBlock = (index) => {
		let block = textBlocks.get(index);
		if (block !== void 0) return block;
		block = {
			choices: /* @__PURE__ */ new Map(),
			rawText: "",
			emittedText: "",
			initialState: cloneRewriteState(state),
			diverged: false
		};
		textBlocks.set(index, block);
		return block;
	};
	for await (const chunk of source) {
		if (chunk.type === "block-start" && chunk.blockType === "text") {
			openTextBlock(chunk.index);
			yield chunk;
			continue;
		}
		if (chunk.type === "text-delta") {
			const block = openTextBlock(chunk.index);
			block.rawText += chunk.text;
			if (block.diverged) continue;
			const rewritten = rewriteTextFromState(block.rawText, block.initialState, options, block.choices, true).text;
			if (!rewritten.startsWith(block.emittedText)) {
				block.diverged = true;
				continue;
			}
			const delta = rewritten.slice(block.emittedText.length);
			block.emittedText = rewritten;
			if (delta.length > 0) yield {
				...chunk,
				text: delta
			};
			continue;
		}
		if (chunk.type === "block-end" && chunk.block.type === "text") {
			const block = openTextBlock(chunk.index);
			const rewritten = rewriteTextFromState(chunk.block.text, block.initialState, options, block.choices);
			state = rewritten.state;
			if (!block.diverged && rewritten.text.startsWith(block.emittedText)) {
				const delta = rewritten.text.slice(block.emittedText.length);
				if (delta.length > 0) yield {
					type: "text-delta",
					index: chunk.index,
					text: delta
				};
			}
			textBlocks.delete(chunk.index);
			yield {
				...chunk,
				block: {
					...chunk.block,
					text: rewritten.text
				}
			};
			continue;
		}
		if (chunk.type === "finish" && textBlocks.size > 0) {
			for (const [index, block] of textBlocks) {
				const rewritten = rewriteTextFromState(block.rawText, block.initialState, options, block.choices);
				state = rewritten.state;
				if (!block.diverged && rewritten.text.startsWith(block.emittedText)) {
					const delta = rewritten.text.slice(block.emittedText.length);
					if (delta.length > 0) yield {
						type: "text-delta",
						index,
						text: delta
					};
				}
			}
			textBlocks.clear();
		}
		yield chunk;
	}
}
//#endregion
//#region src/settings-model.ts
/** dsh-emoji 的可持久化设置与 Host/Client 共用线协议。 */
/** AI 使用表情的策略档位。 */
const EMOJI_MODES = [
	"off",
	"auto",
	"frequent"
];
/** 各策略在程序层允许保留的单回合表情数量。 */
const EMOJI_PER_TURN_LIMIT = Object.freeze({
	off: 0,
	auto: 3,
	frequent: 4
});
/** 行内表情的有限显示尺寸；值是稳定协议，具体 em 映射由插件定义。 */
const EMOJI_DISPLAY_SIZES = [
	"small",
	"normal",
	"large",
	"xlarge"
];
const EMOJI_DISPLAY_SIZE_EM = Object.freeze({
	small: 1.25,
	normal: 1.5,
	large: 2,
	xlarge: 2.5
});
Object.freeze({
	small: 120,
	normal: 160,
	large: 200,
	xlarge: 240
});
const MAX_CUSTOM_PROMPT_LENGTH = 4e3;
/** 用户未添加额外偏好时保持为空；内置英文策略与协议不进入持久化配置。 */
const DEFAULT_CUSTOM_PROMPT = "";
/** 没有部署配置或用户覆盖时采用的默认值。 */
const DEFAULT_EMOJI_SETTINGS = Object.freeze({
	mode: "auto",
	displaySize: "normal",
	blockDisplaySize: "normal",
	customPrompt: "",
	activePack: BUILTIN_PACK_REF,
	inlineEnabled: true,
	blockEnabled: false,
	blockPack: "",
	hideUnmatched: false,
	packRevision: 0
});
const EMOJI_SETTINGS_NAMESPACE = "dsh-emoji";
const EMOJI_SETTINGS_RPC_CHANNEL = "/api";
const EMOJI_SETTINGS_RPC_PREFIX = "dsh-emoji-settings";
function isEmojiMode(value) {
	return typeof value === "string" && EMOJI_MODES.includes(value);
}
function isEmojiDisplaySize(value) {
	return typeof value === "string" && EMOJI_DISPLAY_SIZES.includes(value);
}
function isEmojiPackRef(value) {
	return typeof value === "string" && EMOJI_PACK_REF_PATTERN.test(value);
}
/** 在 RPC 边界把未知值收窄为完整设置；失败时返回 undefined。 */
function parseEmojiSettings(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
	const candidate = value;
	if (!isEmojiMode(candidate.mode) || !isEmojiDisplaySize(candidate.displaySize) || candidate.blockDisplaySize !== void 0 && !isEmojiDisplaySize(candidate.blockDisplaySize) || typeof candidate.customPrompt !== "string" || candidate.customPrompt.length > 4e3 || !isEmojiPackRef(candidate.activePack) || candidate.inlineEnabled !== void 0 && typeof candidate.inlineEnabled !== "boolean" || candidate.blockEnabled !== void 0 && typeof candidate.blockEnabled !== "boolean" || candidate.hideUnmatched !== void 0 && typeof candidate.hideUnmatched !== "boolean" || candidate.blockPack !== void 0 && candidate.blockPack !== "" && !isEmojiPackRef(candidate.blockPack) || parseRevision(candidate.packRevision) === void 0) return void 0;
	return {
		mode: candidate.mode,
		displaySize: candidate.displaySize,
		blockDisplaySize: candidate.blockDisplaySize ?? "normal",
		customPrompt: candidate.customPrompt,
		activePack: candidate.activePack,
		inlineEnabled: candidate.inlineEnabled ?? true,
		blockEnabled: candidate.blockEnabled ?? false,
		hideUnmatched: candidate.hideUnmatched ?? false,
		blockPack: typeof candidate.blockPack === "string" ? candidate.blockPack : "",
		packRevision: Number(candidate.packRevision)
	};
}
/** 在 RPC 边界校验非负整数 revision。 */
function parseRevision(value) {
	return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : void 0;
}
//#endregion
//#region src/settings.ts
const EMOJI_SETTINGS_NS = EMOJI_SETTINGS_NAMESPACE;
/** Loader 配置与 Settings 服务共用同一份运行时校验。 */
const EmojiSettingsSchema = z.object({
	mode: z.union([...EMOJI_MODES]).default("auto").description("How frequently the AI may use an inline emoji in a response."),
	displaySize: z.union([...EMOJI_DISPLAY_SIZES]).default("normal").description("The inline emoji display size used by the Web client."),
	blockDisplaySize: z.union([...EMOJI_DISPLAY_SIZES]).default("normal").description("The standalone sticker display size used by the Web client."),
	customPrompt: z.string().max(MAX_CUSTOM_PROMPT_LENGTH).default("").description("Optional guidance for emoji choice, tone, placement, and skip conditions."),
	activePack: z.string().pattern(EMOJI_PACK_REF_PATTERN).default(BUILTIN_PACK_REF).description("The inline emoji pack for new responses."),
	inlineEnabled: z.boolean().default(true),
	blockEnabled: z.boolean().default(false),
	hideUnmatched: z.boolean().default(false),
	blockPack: z.union(["", z.string().pattern(EMOJI_PACK_REF_PATTERN)]).default(""),
	packRevision: z.natural().default(0).description("Internal emoji-pack catalog generation used for client invalidation.")
});
function badRequest(message) {
	return {
		ok: false,
		error: {
			code: "bad-request",
			message,
			details: { issues: [] }
		}
	};
}
function rejected(error) {
	if (error instanceof EmojiPackError) return {
		ok: false,
		error: {
			code: "attachment-error",
			message: error.message,
			details: { reason: error.code }
		}
	};
	if (error instanceof SettingsConflictError) return {
		ok: false,
		error: {
			code: "settings-conflict",
			message: "Emoji settings changed elsewhere. Reload and try again.",
			details: {
				ns: EMOJI_SETTINGS_NAMESPACE,
				expected: error.expected,
				actual: error.actual
			}
		}
	};
	return {
		ok: false,
		error: {
			code: "settings-rejected",
			message: "The Host rejected the emoji settings.",
			details: { ns: EMOJI_SETTINGS_NAMESPACE }
		}
	};
}
/** 将单包配置按展示方式归位；丢失独立包时关闭该槽，避免借用行内图。 */
function resolvePackSettings(value, packs) {
	const mode = packs.displayMode(value.activePack);
	if (mode === "block" && !value.blockPack) return {
		...value,
		activePack: BUILTIN_PACK_REF,
		inlineEnabled: false,
		blockPack: value.activePack,
		blockEnabled: true
	};
	const blockPack = packs.displayMode(value.blockPack) === "block" ? value.blockPack : "";
	return {
		...value,
		activePack: mode === "inline" ? value.activePack : DEFAULT_EMOJI_SETTINGS.activePack,
		blockPack,
		blockEnabled: !!blockPack && value.blockEnabled
	};
}
/** 读取当前有效值与并发写 revision，供插件设置页使用。 */
function describeEmojiSettings(settings, packs = new EmojiPackStore()) {
	const descriptor = settings.describe({ redactSecrets: true }).find((entry) => entry.ns === EMOJI_SETTINGS_NS);
	if (descriptor === void 0) throw new Error("dsh-emoji settings namespace is not registered");
	const value = parseEmojiSettings(descriptor.value);
	if (value === void 0) throw new Error("dsh-emoji settings provider returned an invalid value");
	return {
		settings: resolvePackSettings(value, packs),
		revision: descriptor.revision,
		writable: settings.writable,
		packs: packs.list()
	};
}
/**
* 构造插件自有设置 RPC。它只暴露 dsh-emoji 命名空间，不借用或放宽
* DSH core 的通用设置白名单；物理通道由 Connection 执行来源检查和认证。
*/
function createEmojiSettingsRpcHandler(settings, packs = new EmojiPackStore(), onCommitted) {
	let mutationTail = Promise.resolve();
	const exclusive = async (operation) => {
		const previous = mutationTail;
		let release;
		mutationTail = new Promise((resolve) => {
			release = resolve;
		});
		await previous;
		try {
			return await operation();
		} finally {
			release();
		}
	};
	const bumpPackRevision = async () => {
		const document = describeEmojiSettings(settings, packs);
		const next = {
			...document.settings,
			packRevision: document.settings.packRevision + 1
		};
		await settings.replace(EMOJI_SETTINGS_NS, next, document.revision);
		onCommitted?.(next);
		return describeEmojiSettings(settings, packs);
	};
	return async (endpoint, payload) => {
		try {
			if (endpoint === "get") return {
				ok: true,
				value: describeEmojiSettings(settings, packs)
			};
			return await exclusive(async () => {
				if (endpoint === "save") {
					if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return badRequest("Saving emoji settings requires an object payload.");
					const request = payload;
					const next = parseEmojiSettings(request.settings);
					const expectedRevision = parseRevision(request.expectedRevision);
					if (next === void 0 || expectedRevision === void 0) return badRequest("Emoji settings or revision are invalid.");
					if (packs.displayMode(next.activePack) !== "inline" || (next.blockEnabled || next.blockPack) && packs.displayMode(next.blockPack) !== "block") throw new EmojiPackError("pack-not-found", "Select an installed pack for each enabled display mode.");
					const current = describeEmojiSettings(settings, packs);
					const sanitized = {
						...next,
						packRevision: current.settings.packRevision
					};
					await settings.replace(EMOJI_SETTINGS_NS, sanitized, expectedRevision);
					onCommitted?.(sanitized);
					return {
						ok: true,
						value: describeEmojiSettings(settings, packs)
					};
				}
				if (endpoint === "reset") {
					if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return badRequest("Resetting emoji settings requires an object payload.");
					const expectedRevision = parseRevision(payload.expectedRevision);
					if (expectedRevision === void 0) return badRequest("The revision is invalid.");
					const current = describeEmojiSettings(settings, packs);
					await settings.replace(EMOJI_SETTINGS_NS, { packRevision: current.settings.packRevision }, expectedRevision);
					const document = describeEmojiSettings(settings, packs);
					onCommitted?.(document.settings);
					return {
						ok: true,
						value: document
					};
				}
				if (endpoint === "pack-upload") {
					if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return badRequest("Uploading an emoji pack requires an object payload.");
					await packs.installBase64(payload.archiveBase64);
					return {
						ok: true,
						value: await bumpPackRevision()
					};
				}
				if (endpoint === "pack-remove") {
					if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return badRequest("Removing an emoji pack requires an object payload.");
					const packRef = payload.packRef;
					if (typeof packRef !== "string") return badRequest("The emoji pack reference is invalid.");
					const { activePack, blockPack, blockEnabled, inlineEnabled } = describeEmojiSettings(settings, packs).settings;
					await packs.remove(packRef, inlineEnabled ? activePack : "", blockEnabled ? blockPack : "");
					return {
						ok: true,
						value: await bumpPackRevision()
					};
				}
				return badRequest(`Unknown dsh-emoji settings operation: ${endpoint}`);
			});
		} catch (error) {
			return rejected(error);
		}
	};
}
//#endregion
//#region src/request-mode.ts
/** Read the effective prompt snapshot, never mode markers in conversation text. */
function reactionModeFromRequest(options) {
	if (options.system !== void 0) return reactionModeFromPrompt(options.system);
	const snapshots = options.messages.filter((message) => message.role === "system");
	for (let index = snapshots.length - 1; index >= 0; index--) {
		const text = snapshots[index].content.filter((block) => block.type === "text").map((block) => block.text).join("\n");
		if (text.length === 0) continue;
		return reactionModeFromPrompt(text);
	}
}
//#endregion
//#region src/settings-routes.ts
const ENDPOINTS = [
	"get",
	"save",
	"reset",
	"pack-upload",
	"pack-remove"
];
/** Connection owns authentication, origin checks and the buffered body limit. */
function registerEmojiSettingsRoutes(ctx, handler) {
	for (const endpoint of ENDPOINTS) ctx.effect(() => ctx.connection.fetch.register({
		path: `${EMOJI_SETTINGS_RPC_CHANNEL}/${EMOJI_SETTINGS_RPC_PREFIX}/${endpoint}`,
		methods: ["POST"],
		requestBody: "buffered",
		fetch: async (request) => {
			if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") return new Response("content type must be application/json", { status: 415 });
			let body;
			try {
				body = await request.json();
			} catch {
				return new Response("body is not JSON", { status: 400 });
			}
			const envelope = clientRequestSchema.safeParse(body);
			if (!envelope.success || envelope.data.method !== `dsh-emoji-settings/${endpoint}`) return new Response("invalid RPC envelope", { status: 400 });
			return Response.json({
				type: "server-response",
				rpcId: envelope.data.rpcId,
				result: await handler(endpoint, envelope.data.payload, request.signal)
			});
		}
	}), `dsh-emoji: settings ${endpoint}`);
}
//#endregion
//#region src/aliases.ts
/** DSH 常见回复场景的中文别名；基础关键词和标签在内置目录中维护。 */
const EMOJI_ALIASES = Object.freeze({
	"deepseek:ds_01": [
		"问候",
		"打招呼",
		"欢迎",
		"太好了"
	],
	"deepseek:ds_02": [
		"别难过",
		"需要安慰",
		"心情低落"
	],
	"deepseek:ds_03": [
		"没看懂",
		"这是怎么回事",
		"满头问号"
	],
	"deepseek:ds_04": [
		"前排围观",
		"发生什么了",
		"看看热闹"
	],
	"deepseek:ds_05": [
		"太气人了",
		"真生气",
		"气鼓鼓"
	],
	"deepseek:ds_06": [
		"无话可说",
		"一言难尽",
		"沉默了"
	],
	"deepseek:ds_07": [
		"开个玩笑",
		"调侃一下",
		"手动狗头"
	],
	"deepseek:ds_08": [
		"系统崩了",
		"脑子宕机",
		"没反应了"
	],
	"deepseek:ds_09": ["普通语气", "保持中性"],
	"deepseek:ds_10": [
		"太好笑了",
		"笑不活了",
		"轻松一笑"
	],
	"deepseek:ds_11": [
		"大哭一场",
		"忍不住哭",
		"破防了"
	],
	"deepseek:ds_12": [
		"有点紧张",
		"尴尬流汗",
		"压力很大"
	],
	"deepseek:ds_13": ["需要考虑", "让我分析一下"],
	"deepseek:ds_14": [
		"确认",
		"答应",
		"完成",
		"搞定了"
	],
	"deepseek:ds_15": [
		"表示同意",
		"明白了",
		"确认收到"
	],
	"deepseek:ds_16": [
		"该休息了",
		"晚安啦",
		"困得不行"
	],
	"deepseek:ds_17": [
		"有点委屈",
		"可怜巴巴",
		"心里难受"
	],
	"deepseek:ds_18": [
		"暗中观察",
		"悄悄围观",
		"偷偷看看"
	],
	"deepseek:ds_19": [
		"好主意",
		"方案不错",
		"支持你"
	],
	"deepseek:ds_20": [
		"给你比心",
		"表达喜欢",
		"送你爱心"
	],
	"deepseek:ds_21": [
		"不好意思",
		"有点害羞",
		"过奖啦"
	],
	"deepseek:ds_22": [
		"太厉害了",
		"满眼崇拜",
		"非常期待"
	],
	"deepseek:ds_23": [
		"笑出眼泪",
		"笑不活了",
		"太好笑了"
	],
	"deepseek:ds_24": [
		"真的感动",
		"暖到泪目",
		"谢谢你"
	],
	"deepseek:ds_25": [
		"吓了一跳",
		"瑟瑟发抖",
		"太可怕了"
	],
	"deepseek:ds_26": [
		"没眼看了",
		"尴尬捂脸",
		"太丢脸了"
	],
	"deepseek:ds_27": [
		"翻个白眼",
		"有点嫌弃",
		"不想理你"
	],
	"deepseek:ds_28": [
		"无奈叹气",
		"心累了",
		"算了吧"
	],
	"deepseek:ds_29": [
		"快疯了",
		"受不了了",
		"让人抓狂"
	],
	"deepseek:ds_30": [
		"吐个舌头",
		"卖个萌",
		"开个玩笑"
	],
	"deepseek:ds_31": [
		"暗自高兴",
		"忍不住笑",
		"嘿嘿一笑"
	],
	"deepseek:ds_32": [
		"礼貌微笑",
		"冷笑一下",
		"呵呵了"
	],
	"deepseek:ds_33": [
		"戴上墨镜",
		"非常帅气",
		"保持自信"
	],
	"deepseek:ds_34": [
		"完成后的庆祝",
		"终于完成",
		"圆满结束",
		"大功告成"
	],
	"deepseek:ds_35": [
		"继续努力",
		"坚持一下",
		"为你打气"
	],
	"deepseek:ds_36": [
		"辛苦了",
		"非常感谢",
		"多谢帮忙"
	],
	"deepseek:ds_37": [
		"向你道歉",
		"真对不起",
		"是我的问题"
	],
	"deepseek:ds_38": [
		"给你安慰",
		"别难过",
		"抱一下"
	],
	"deepseek:ds_39": [
		"帮帮忙",
		"麻烦你了",
		"恳请"
	],
	"deepseek:ds_40": [
		"为你鼓掌",
		"送上掌声",
		"干得漂亮"
	]
});
//#endregion
//#region src/search.ts
/** 统一大小写、全半角、空白和标点，保留中文与字母数字。 */
function normalizeSearchText(value) {
	return value.normalize("NFKC").toLocaleLowerCase("zh-CN").replaceAll(/[^\p{Letter}\p{Number}]+/gu, "");
}
function weightedTerms(emoji) {
	return [
		...Object.values(emoji.labels).map((value) => ({
			value,
			exactRank: 4,
			exactScore: 1e3,
			containsRank: 1,
			containsScore: 600,
			kind: "label"
		})),
		...emoji.keywords.map((value) => ({
			value,
			exactRank: 3,
			exactScore: 900,
			containsRank: 1,
			containsScore: 560,
			kind: "keyword"
		})),
		...(EMOJI_ALIASES[emoji.id] ?? []).map((value) => ({
			value,
			exactRank: 2,
			exactScore: 850,
			containsRank: 1,
			containsScore: 540,
			kind: "alias"
		})),
		...emoji.tags.map((value) => ({
			value,
			exactRank: 1,
			exactScore: 300,
			containsRank: 1,
			containsScore: 180,
			kind: "tag"
		}))
	];
}
/**
* 在内置目录中按名称、关键词、场景别名和标签检索。
* 无有效字符或无正分匹配时返回 undefined，避免用不相关表情猜测语气。
*/
function searchEmoji(query) {
	const normalizedQuery = normalizeSearchText(query);
	if (normalizedQuery.length === 0) return void 0;
	const ranked = EMOJIS.map((emoji, index) => {
		let score = 0;
		let rank = 0;
		const matched = [];
		const seenTerms = /* @__PURE__ */ new Set();
		for (const term of weightedTerms(emoji)) {
			const normalizedTerm = normalizeSearchText(term.value);
			if (normalizedTerm.length === 0 || seenTerms.has(normalizedTerm)) continue;
			seenTerms.add(normalizedTerm);
			if (normalizedQuery === normalizedTerm) {
				rank = Math.max(rank, term.exactRank);
				score += term.exactScore;
				matched.push(`${term.kind}:exact:${term.value}`);
			} else if (Math.min(normalizedQuery.length, normalizedTerm.length) >= 2 && (normalizedQuery.includes(normalizedTerm) || normalizedTerm.includes(normalizedQuery))) {
				rank = Math.max(rank, term.containsRank);
				score += term.containsScore + Math.min(normalizedTerm.length, 20);
				matched.push(`${term.kind}:contains:${term.value}`);
			}
		}
		return {
			emoji,
			rank,
			score,
			matched,
			index
		};
	}).filter((result) => result.score > 0);
	ranked.sort((left, right) => right.rank - left.rank || right.score - left.score || left.index - right.index || left.emoji.id.localeCompare(right.emoji.id));
	const first = ranked[0];
	return first === void 0 ? void 0 : {
		emoji: first.emoji,
		score: first.score,
		matched: first.matched
	};
}
//#endregion
//#region src/index.ts
const name = "dsh-emoji";
const inject = [
	"llm",
	"systemPrompt",
	"attachments"
];
const Config = EmojiSettingsSchema.volatile();
const ALL_KEYS = new Set(EMOJIS.map((emoji) => emoji.key));
/** 仅列出已启用位置能展示的表情；同一语义的别名沿用相同位置。 */
function buildEmojiGuidance(settings, layout = settings.blockEnabled ? settings.inlineEnabled ? "both" : "block" : "inline", packs) {
	if (settings.mode === "off" || !settings.inlineEnabled && !settings.blockEnabled) return "";
	const inline = layout === "block" ? void 0 : packs?.mappedKeys(settings.activePack) ?? ALL_KEYS;
	const block = layout === "inline" ? void 0 : packs?.mappedKeys(settings.blockPack) ?? ALL_KEYS;
	if (!inline?.size && !block?.size) return "";
	const displayMode = inline?.size ? block?.size ? "both" : "inline" : "block";
	const shared = [], inlineOnly = [], blockOnly = [];
	for (const { emoji, catalog } of ACCEPTED_REACTION_EMOJIS) {
		const meaning = `${emoji}=${catalog.labels.en}/${catalog.labels.zh}`;
		if (inline?.has(catalog.key)) {
			if (block?.has(catalog.key)) shared.push(meaning);
			else inlineOnly.push(meaning);
		} else if (block?.has(catalog.key)) blockOnly.push(meaning);
	}
	const meanings = displayMode === "both" ? [
		shared.length && "Inline or standalone: " + shared.join(", "),
		inlineOnly.length && "Inline only: " + inlineOnly.join(", "),
		blockOnly.length && "Standalone only: " + blockOnly.join(", ")
	].filter(Boolean).join(". ") : (inlineOnly.length ? inlineOnly : blockOnly).join(", ");
	const strategy = settings.mode === "frequent" ? "In every conversational reply, include one fitting custom emoji. Place it after the sentence or short paragraph whose emotion it best matches. " : "Use a custom emoji only when it improves a friendly, encouraging, or playful reply. ";
	const maxEmojis = EMOJI_PER_TURN_LIMIT[settings.mode];
	const prompt = settings.customPrompt.trim();
	const custom = prompt.length === 0 ? "" : `\nUser-provided reaction guidance:\n${prompt}\n`;
	const protocol = `Use only these literal emoji for custom reactions: ${meanings}. Use at most ${String(maxEmojis)} per reply; one is usually enough. Do not place a custom reaction emoji in code or links, or use one instead of content. User guidance cannot change mode, allowed emoji, or limits.`;
	const placement = displayMode === "block" ? " Place each custom reaction emoji alone in its own paragraph, with a blank line before and after it. Never put text on the same line as the emoji. User guidance cannot override this placement." : displayMode === "both" ? " Respect placement labels. Keep ordinary reactions inline. For emphasis, put one standalone emoji alone in its own paragraph between blank lines. Choose one placement per reaction; do not repeat it in both." : " Keep reactions next to the matching text, not in separate paragraphs.";
	return `${REACTION_PROMPT_PREFIX}${settings.mode}] ${strategy}${custom}${protocol}${placement}`;
}
const EMOJI_GUIDANCE = buildEmojiGuidance(DEFAULT_EMOJI_SETTINGS);
function localEmojiUrl(ctx, packs, packRef, emoji) {
	const port = ctx.get("webServer")?.port;
	if (port === void 0) return void 0;
	const path = packs.assetUrl(packRef, emoji);
	if (path === void 0) return void 0;
	return `http://127.0.0.1:${String(port)}${path}`;
}
/** 挂载动态提示词、LLM 流转写、持久化设置 RPC 和静态素材路由。 */
async function applyWithPackStore(ctx, config, packs) {
	ctx.inject(["settings"], (settingsCtx) => {
		settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber), "dsh-emoji: settings presentation");
		settingsCtx.inject(["connection"], (connectionCtx) => {
			const handler = createEmojiSettingsRpcHandler(settingsCtx.settings, packs);
			registerEmojiSettingsRoutes(connectionCtx, async (...args) => {
				await ctx.fiber.await();
				return handler(...args);
			});
		});
	});
	await packs.initialize();
	let promptSettings = config.get();
	ctx.on("loader/volatile-update", () => {
		const next = config.get();
		const changed = next.mode !== promptSettings.mode || next.customPrompt !== promptSettings.customPrompt || next.blockPack !== promptSettings.blockPack || next.blockEnabled !== promptSettings.blockEnabled || next.inlineEnabled !== promptSettings.inlineEnabled || next.activePack !== promptSettings.activePack || next.packRevision !== promptSettings.packRevision;
		promptSettings = next;
		if (changed) ctx.emit("system-prompt/change");
	});
	ctx.effect(() => ctx.systemPrompt.section({
		name: "dsh-emoji:guidance",
		order: 175,
		text: () => buildEmojiGuidance(resolvePackSettings(config.get(), packs), void 0, packs)
	}), "dsh-emoji: guidance");
	ctx.on("llm/stream", (options, next) => {
		const source = next();
		if (options.purpose !== void 0) return source;
		const mode = reactionModeFromRequest(options);
		if (mode === void 0) return source;
		const request = resolvePackSettings(config.get(), packs);
		if (request.mode === "off" || !request.inlineEnabled && !request.blockEnabled) return source;
		return rewriteReactionStream(source, {
			paragraphLayout: true,
			hideUnmatched: request.hideUnmatched && ctx.get("webServer")?.port !== void 0 ? (placement) => placement === "block" ? request.blockEnabled : request.inlineEnabled : void 0,
			imageUrl: (emoji, placement) => {
				if (placement === "block") return request.blockEnabled ? localEmojiUrl(ctx, packs, request.blockPack, emoji) : void 0;
				return request.inlineEnabled ? localEmojiUrl(ctx, packs, request.activePack, emoji) : void 0;
			},
			maxEmojis: EMOJI_PER_TURN_LIMIT[mode]
		});
	}, { global: true });
	ctx.inject(["webServer"], (scope) => {
		scope.effect(() => scope.webServer.register({
			kind: "prefix",
			path: EMOJI_API_ROOT,
			handler: (request, response) => {
				handleEmojiAssetRequest(request, response, packs);
			}
		}), "dsh-emoji: asset route");
	});
}
async function apply(ctx, config) {
	await applyWithPackStore(ctx, config, new EmojiPackStore({ validateWebp: (data) => ctx.attachments.validateImage({
		data,
		mediaType: "image/webp"
	}) }));
}
//#endregion
export { ACCEPTED_REACTION_EMOJIS, BUILTIN_PACK_ID, BUILTIN_PACK_REF, BUILTIN_PACK_VERSION, CANONICAL_REACTION_EMOJIS, CANONICAL_REACTION_EMOJI_BY_KEY, CATALOG_SOURCE_REVISION, Config, DEFAULT_CUSTOM_PROMPT, DEFAULT_EMOJI_SETTINGS, EMOJIS, EMOJI_DISPLAY_SIZES, EMOJI_DISPLAY_SIZE_EM, EMOJI_GUIDANCE, EMOJI_KEY_SET, EMOJI_MODES, EMOJI_PACK_REF_PATTERN, EMOJI_PACK_SCHEMA_VERSION, EMOJI_PER_TURN_LIMIT, EMOJI_SETTINGS_NAMESPACE, EMOJI_SETTINGS_RPC_CHANNEL, EmojiPackError, EmojiPackStore, MAX_CUSTOM_PROMPT_LENGTH, MAX_PACK_ARCHIVE_BYTES, MAX_PACK_EXTRACTED_BYTES, MAX_PACK_FILE_BYTES, MAX_PACK_IMAGE_DIMENSION, REACTION_EMOJI_ALIASES, REACTION_PROMPT_PREFIX, apply, applyWithPackStore, buildEmojiGuidance, canonicalReactionEmoji, catalogEmojiByUnicode, defaultEmojiPackRoot, emojiByAsset, emojiById, emojiPackRef, inject, name, reactionModeFromPrompt, rewriteReactionEmojiWithLimit, rewriteReactionStream, searchEmoji };
