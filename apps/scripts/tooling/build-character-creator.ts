import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import vue from '@vitejs/plugin-vue';
import { build, type Plugin } from 'vite';
import { z } from 'zod';
import { createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { openingDirectorySchemaV1 } from '@daoyuan/catalog/opening/directory';
import { OPENING_CORE_VERSIONS } from '@daoyuan/catalog/versioning/cards';
import { openingBuiltinSnapshotSchema } from '@daoyuan/catalog-data/opening/contracts';

const scriptsRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
export const CHARACTER_CREATOR_REGEX_ID = 'ed4a8d68-33cc-4f66-bb7f-a1d4fd0e70c4';
export const CHARACTER_CREATOR_GLOBAL = 'DaoYuanCharacterCreator';
export const DEFAULT_CHARACTER_CREATOR_DIRECTORY = path.resolve(scriptsRoot, '..', '..', 'artifacts', 'character-creator');
const publicCharacterCreatorDirectory = path.join(scriptsRoot, 'public', 'scripts', 'character-creator');

/** SillyTavern's native Regex JSON is a third-party format, not a Workshop Envelope. */
export const characterCreatorRegexSchema = z.object({
  id: z.uuidv4(), scriptName: z.string().min(1), findRegex: z.literal('\\[重塑仙缘\\]'),
  replaceString: z.string().min(1), trimStrings: z.array(z.string()).length(0),
  placement: z.tuple([z.literal(2)]), disabled: z.literal(false),
  markdownOnly: z.literal(true), promptOnly: z.literal(false), runOnEdit: z.literal(true),
  substituteRegex: z.literal(0), minDepth: z.null(), maxDepth: z.null(),
});
export type CharacterCreatorRegex = z.infer<typeof characterCreatorRegexSchema>;
export type BuildCharacterCreatorOptions = {
  workshopOrigin: string;
  outputDirectory?: string;
  includeDebug?: boolean;
};
export type CharacterCreatorBuildResult = {
  regex: CharacterCreatorRegex;
  javascript: string;
  css: string;
  outputDirectory: string;
  regexPath: string;
  debugHtmlPath: string | null;
  runtimePath: string | null;
  guidancePath: string;
};

function origin(input: string): string {
  const url = new URL(input);
  if (!['https:', 'http:'].includes(url.protocol) || url.origin !== input || url.username || url.password) {
    throw new TypeError('workshopOrigin must be an explicit HTTP(S) origin without path or credentials');
  }
  return input;
}

/** Base64 keeps HTML end tags, Markdown fences, Tavern macros and $1 groups out of the replacement surface. */
function encodeInlinePayload(source: string): string { return Buffer.from(source, 'utf8').toString('base64'); }

export function createCharacterCreatorHtml(javascript: string, css: string, boot: string, debug = false): string {
  const payload = encodeInlinePayload(`${javascript}\n${boot}`);
  const styles = encodeInlinePayload(css);
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"><meta name="robots" content="noindex,nofollow"><title>重塑仙缘${debug ? ' · 本地演示' : ''}</title>
<style>html,body{margin:0;padding:0;color:var(--foreground)}</style>
${debug ? '<script src="./vue.runtime.global.prod.js"></script><script src="./zod.global.js"></script>' : ''}</head><body>
<div id="daoyuan-character-creator" role="region" aria-label="重塑仙缘">正在载入开局创建器…</div>
<script>(function(){
var root=document.getElementById('daoyuan-character-creator');
var runtime=globalThis.Vue;
if(!runtime||typeof runtime.createApp!=='function'||typeof runtime.shallowRef!=='function'||!/^3\\.(?:[5-9]|[1-9]\\d)(?:\\.|$)/.test(runtime.version||'')){
root.textContent='重塑仙缘需要酒馆助手提供 Vue 3.5 或更新的 Vue 3 runtime。请更新酒馆助手并检查内置第三方库是否加载完成。';return;}
var zod=globalThis.z;
if(!zod||typeof zod.object!=='function'||typeof zod.uuidv4!=='function'){
root.textContent='重塑仙缘需要酒馆助手提供 zod v4 校验库。请更新酒馆助手并检查内置第三方库是否加载完成。';return;}
function decode(value){return new TextDecoder().decode(Uint8Array.from(atob(value),function(c){return c.charCodeAt(0);}));}
try{var style=document.createElement('style');style.textContent=decode('${styles}');document.head.appendChild(style);
var script=document.createElement('script');script.textContent=decode('${payload}');document.body.appendChild(script);
}catch(error){root.textContent='创建器未能加载。请检查酒馆助手版本后重新打开，当前聊天未提交开局。';}
})();</script></body></html>`;
}

function productionBoot(): string {
  return `void ${CHARACTER_CREATOR_GLOBAL}.bootstrapCharacterCreator(window).catch(function(error){var root=document.getElementById('daoyuan-character-creator');if(root){root.replaceChildren();var message=document.createElement('p');message.style.cssText='padding:1.5rem;font:1rem/1.8 sans-serif';message.textContent=error&&error.name==='ZodError'?'酒馆助手提供的接口不完整。请更新酒馆助手，确认角色卡版本后重新打开。':error instanceof Error?error.message:'未能连接酒馆助手，请更新后重新打开创建器。';root.appendChild(message);}});`;
}

function debugBoot(workshopOrigin: string): string {
  const values = createOpeningDraft();
  values.protagonist = { ...values.protagonist, name: '林青', gender: '女', race: '狐族', identity: '青丘散修', realm: '筑基初期', spiritRoot: '火灵根', appearance: '眉眼清澈，衣衫素净，腰间系着一枚旧玉佩。' };
  const profileDescription = '青丘散修，因一封没有署名的旧信离开熟悉的山林。她记得草药的气味、照看灵兽的办法，也记得独自赶路时要先找到水源，却始终想不起信上那个模糊的名字。她习惯先听别人把话说完，再温和地追问细节，不会因一句许诺便交出自己的信任。\n\n腰间旧玉偶尔会在月下发暖，让她想起竹叶声与一阵遥远的铃音。她希望沿着这些零散线索找到旧友，也愿意先帮助路上遇见的人。';
  const presets = [
    { source: 0, entryId: 'entry_00000000-0000-7000-8000-000000000001', displayName: '青丘来客', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青', race: '狐族', gender: '女', realm: '筑基初期', spiritRoot: '火灵根', identity: profileDescription, appearance: '银白长发束在肩后，蓝色眼眸清澈，旧斗篷上还沾着林间的露水。' }, opening: { kind: 'generated', scene: '暮色渐深，你来到山门前。腰间旧玉微微发暖，一封未署名的请帖指向了青丘。' } } },
    { source: 1, entryId: 'entry_00000000-0000-7000-8000-000000000002', displayName: '山门散修', scope: 'complete', values: { mode: 'normal', protagonist: { name: '沈知微', race: '人族', identity: '初入仙途' }, opening: { kind: 'generated', scene: '清晨的山门前，试炼钟声响起。你的仙途，要从眼前的石阶开始。' } } },
    { source: 2, entryId: 'entry_00000000-0000-7000-8000-000000000003', displayName: '草木初醒', scope: 'complete', values: { mode: 'simple', protagonist: { name: '碧萝', race: '灵族', identity: '山林来客' }, opening: { kind: 'generated', scene: '你在一场春雨中醒来，群山第一次有了声音。' } } },
  ];
  const directory = openingDirectorySchemaV1.parse({ schemaVersion: 1, data: {
    sources: ['青丘开局合集', '凡间修行录', '灵境拾遗'].map((name, index) => ({ packageId: `mod:pub_v1_00000000000000000000000000000000.local_demo_${index + 1}`, version: '1.0.0', displayName: `本地演示 · ${name}` })),
    presets, atoms: { protagonist: [0, 1, 2], 'protagonist.name': [0, 1, 2], 'protagonist.race': [0, 1, 2], 'protagonist.identity': [0, 1, 2], 'protagonist.gender': [0], 'protagonist.realm': [0], 'protagonist.spiritRoot': [0], 'protagonist.appearance': [0], opening: [0, 1, 2] },
  } });
  return `(function(){
var values=${JSON.stringify(values)};var directory=${JSON.stringify(directory)};
var state={status:'ready',directory:directory,error:null};
var unavailable=function(){return Promise.reject(new Error('本地演示不连接酒馆，不能开始游戏。'));};
var host={target:null,initialDraft:{values:values,step:0,pending:null},initialError:null,
saveDraft:function(){},start:unavailable,resume:unavailable,retryWithNewWorldbook:unavailable,
pending:function(){return null;},rawDraft:function(){return null;},rawLegacyPresets:function(){return null;},resetDraft:function(){},reloadDraft:function(){return null;},
legacyPresets:function(){return {presets:[],warning:null};},subscribe:function(){return function(){};},dispose:function(){}};
var client={getSnapshot:function(){return state;},subscribe:function(){return function(){};},mountAccess:function(){return function(){};},load:function(){return Promise.resolve(directory);},refresh:function(){return Promise.resolve(directory);},dispose:function(){}};
${CHARACTER_CREATOR_GLOBAL}.mountCharacterCreator(document.getElementById('daoyuan-character-creator'),{host:host,directoryClient:client,workshopOrigin:${JSON.stringify(workshopOrigin)}});
var note=document.querySelector('.cc-global-note');if(note)note.textContent='本地演示 · 示例预设只用于界面检查，不代表已发布 MOD；开始游戏已禁用。';
})();`;
}

/**
 * Share version pools in the bundle: one full base pool plus top-level key overrides for pools
 * that drifted from it. Identical pools collapse to the base reference; a pool sharing no key
 * with the base degenerates to a full copy, never worse than whole-pool deduplication.
 */
export function createOpeningDataModule(snapshots: Record<string, unknown>): string {
  const groups = new Map<string, string[]>();
  for (const [version, data] of Object.entries(snapshots)) {
    const json = JSON.stringify(data);
    const versions = groups.get(json) ?? [];
    versions.push(version);
    groups.set(json, versions);
  }
  const [baseJson, baseVersions] = [...groups.entries()].reduce((largest, group) => (group[1].length > largest[1].length ? group : largest));
  const base: Record<string, unknown> = JSON.parse(baseJson) as Record<string, unknown>;
  const declarations = [`const base=${baseJson};`];
  const references = new Map<string, string>(baseVersions.map((version) => [version, 'base']));
  let index = 0;
  for (const [json, versions] of groups) {
    if (json === baseJson) continue;
    index += 1;
    const pool = JSON.parse(json) as Record<string, unknown>;
    const overrides = Object.fromEntries(Object.entries(pool).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key])));
    const name = `overrides${index}`;
    declarations.push(`const ${name}=${JSON.stringify(overrides)};`);
    const reference = `{...base,...${name}}`;
    for (const version of versions) references.set(version, reference);
  }
  const entries = [...references.entries()].map(([version, reference]) => `${JSON.stringify(version)}:${reference}`);
  return `${declarations.join('\n')}\nexport default {${entries.join(',')}};`;
}

function openingDataPlugin(): Plugin {
  const entryPath = require.resolve('@daoyuan/catalog-data/opening');
  const moduleId = '\0character-creator-opening-data';
  return {
    name: 'character-creator-opening-data',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './builtin-data.json' && importer === entryPath) return moduleId;
    },
    async load(id) {
      if (id !== moduleId) return;
      const snapshots = openingBuiltinSnapshotSchema.parse(JSON.parse(
        await fs.readFile(path.join(path.dirname(entryPath), 'builtin-data.json'), 'utf8'),
      ));
      return createOpeningDataModule(snapshots);
    },
  };
}

/** The host exposes the zod module namespace as `z`; the shim reproduces that shape for local documents. */
export async function buildZodGlobalShim(): Promise<string> {
  const built = await build({
    configFile: false, envDir: false, root: scriptsRoot, publicDir: false, logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false, emptyOutDir: false, copyPublicDir: false, target: 'es2022', minify: true, sourcemap: false,
      lib: { entry: path.join(scriptsRoot, 'tooling', 'zod-global-shim.ts'), name: 'DaoYuanZodShim', formats: ['iife'], fileName: 'zod-shim' },
    },
  });
  const outputs = (Array.isArray(built) ? built : [built]).flatMap((result) => ('output' in result ? result.output : []));
  const chunks = outputs.filter((output) => output.type === 'chunk');
  if (chunks.length !== 1 || !chunks[0]?.isEntry) throw new Error('zod shim must produce one IIFE');
  return chunks[0].code;
}

export async function buildCharacterCreator(options: BuildCharacterCreatorOptions): Promise<CharacterCreatorBuildResult> {
  const workshopOrigin = origin(options.workshopOrigin);
  const outputDirectory = path.resolve(options.outputDirectory ?? DEFAULT_CHARACTER_CREATOR_DIRECTORY);
  if (outputDirectory === publicCharacterCreatorDirectory && process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED !== 'true') {
    throw new Error('Scripts zone is disabled. Use an explicit --out-dir outside public for isolated local artifacts.');
  }
  const built = await build({
    configFile: false, envDir: false, root: scriptsRoot, publicDir: false, logLevel: 'warn',
    plugins: [openingDataPlugin(), vue()], resolve: { alias: { '@': path.join(scriptsRoot, 'src') } },
    define: { __DAOYUAN_WORKSHOP_ORIGIN__: JSON.stringify(workshopOrigin), 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
    build: {
      write: false, emptyOutDir: false, copyPublicDir: false, target: 'es2022', minify: true,
      cssCodeSplit: false, sourcemap: false,
      lib: { entry: path.join(scriptsRoot, 'src/modules/character-creator/main.ts'), name: CHARACTER_CREATOR_GLOBAL, formats: ['iife'], fileName: 'character-creator' },
      rolldownOptions: { external: ['vue', 'zod'], output: { globals: { vue: 'Vue', zod: 'z' } } },
    },
  });
  const outputs = (Array.isArray(built) ? built : [built]).flatMap((result) => {
    if (!('output' in result)) throw new Error('Unexpected watch build result');
    return result.output;
  });
  const chunks = outputs.filter((output) => output.type === 'chunk');
  const assets = outputs.filter((output) => output.type === 'asset');
  if (chunks.length !== 1 || !chunks[0]?.isEntry || chunks[0].dynamicImports.length
    || chunks[0].imports.some((dependency) => dependency !== 'vue' && dependency !== 'zod')
    || assets.some((asset) => !asset.fileName.endsWith('.css'))) throw new Error('Character creator must produce one self-contained IIFE and CSS only');
  const javascript = chunks[0].code;
  const css = assets.map((asset) => typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8')).join('\n');
  if (!css.trim()) throw new Error('Character creator stylesheet was not emitted');
  const html = createCharacterCreatorHtml(javascript, css, productionBoot());
  const regex = characterCreatorRegexSchema.parse({
    id: CHARACTER_CREATOR_REGEX_ID, scriptName: '重塑仙缘 · Workshop 开局创建器',
    findRegex: '\\[重塑仙缘\\]', replaceString: `\`\`\`html\n${html}\n\`\`\``, trimStrings: [], placement: [2],
    disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null,
  });
  const regexPath = path.join(outputDirectory, 'character-creator.regex.json');
  const guidancePath = path.join(outputDirectory, 'authoring-notes.md');
  const includeDebug = options.includeDebug !== false;
  const debugHtmlPath = includeDebug ? path.join(outputDirectory, 'debug.html') : null;
  const runtimePath = includeDebug ? path.join(outputDirectory, 'vue.runtime.global.prod.js') : null;
  const zodPath = includeDebug ? path.join(outputDirectory, 'zod.global.js') : null;
  const debugHtml = includeDebug ? createCharacterCreatorHtml(javascript, css, debugBoot(workshopOrigin), true) : null;
  const vueRuntime = includeDebug ? await fs.readFile(require.resolve('vue/dist/vue.runtime.global.prod.js')) : null;
  const zodShim = includeDebug ? await buildZodGlobalShim() : null;
  await fs.mkdir(outputDirectory, { recursive: true });
  await fs.writeFile(regexPath, `${JSON.stringify(regex, null, 2)}\n`);
  await fs.writeFile(path.join(outputDirectory, 'character-creator.iife.js'), javascript);
  await fs.writeFile(path.join(outputDirectory, 'character-creator.css'), css);
  await fs.writeFile(guidancePath, `# 重塑仙缘创建器本地产物\n\n此目录由当前源码生成，尚未发布、签名或取得 Workshop MOD 身份。\n\n- Regex 文件：character-creator.regex.json；在 Workshop 作者表单中按普通 Regex JSON 导入。\n- Regex ID：${CHARACTER_CREATOR_REGEX_ID}，区别于原版创建器；不修改源卡或已发布 CardManifest。\n- 依赖建议：组件 daoyuan.worldbook.core.mvu，精确范围 ${OPENING_CORE_VERSIONS.join(' || ')}。\n- 冲突建议：组件 daoyuan.character_creator；通过现有组件替换与安装预览处理。\n- Workshop 读取 origin：${workshopOrigin}。\n- 执行要求：消息 iframe 中酒馆助手提供 Vue 3.5+ 的 Vue 3 runtime、内置 zod（v4，暴露为 \`z\` 全局）及 Tavern API。\n- Regex 内 HTML、CSS 和编译后 IIFE 全部内联；Base64 保留脚本结束标签、Markdown 围栏、Tavern 宏及替换分组的字面值，无运行时模板编译或远程创建器代码。\n- debug.html 只使用本地复制的 Vue runtime、zod 全局垫片与明确示例，不能写入 Tavern 或开始游戏。\n\n构建不发布 CDN，不创建 MOD 包身份或签名；安装和发布使用既有 Workshop 流程。\n`);
  if (debugHtmlPath && debugHtml && runtimePath && zodPath && vueRuntime && zodShim) {
    await fs.writeFile(debugHtmlPath, debugHtml);
    await fs.writeFile(runtimePath, vueRuntime);
    await fs.writeFile(zodPath, zodShim);
  }
  return { regex, javascript, css, outputDirectory, regexPath, debugHtmlPath, runtimePath, guidancePath };
}

async function main() {
  const { values } = parseArgs({ options: {
    'workshop-origin': { type: 'string' }, 'out-dir': { type: 'string' }, 'skip-debug': { type: 'boolean', default: false },
  } });
  if (!values['workshop-origin']) throw new Error('Required: --workshop-origin <http(s)://host>');
  const result = await buildCharacterCreator({ workshopOrigin: values['workshop-origin'], outputDirectory: values['out-dir'], includeDebug: !values['skip-debug'] });
  console.log(JSON.stringify({ regex: result.regexPath, debugHtml: result.debugHtmlPath, authoringNotes: result.guidancePath, bytes: Buffer.byteLength(result.regex.replaceString) }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
