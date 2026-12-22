import { cp, mkdir, mkdtemp, readFile, symlink, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { OPENING_CORE_VERSIONS, formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const object = z.record(z.string(), z.json());
const OPENING_TAVERN_VERSION = '1.19.0';
/** The default loopback port; independent fixtures choose their own with `port`. */
const OPENING_TAVERN_PORT = 18765;
const loopbackUrl = (port: number) => `http://127.0.0.1:${port}`;
const cards = OPENING_CORE_VERSIONS.map((version) => {
  const label = formatCardCoreVersionLabel(version);
  return { version, avatar: `opening-v${label.replaceAll('.', '')}.png`,
    name: `《道渊》v${label}`, primaryWorldbook: `道渊原书 v${label.replaceAll('.', '')} E2E` };
});
export const openingScenarioSchema = z.object({
  firstText: z.string().min(1), generatedFirstText: z.string().min(1), openingLocation: z.string().min(1),
});
type OpeningScenario = z.infer<typeof openingScenarioSchema>;

const fixtureManifestSchema = z.object({
  kind: z.literal('daoyuan-opening-isolated-tavern'),
  root: z.string(), runtime: z.string(), data: z.string(), config: z.string(),
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{2,5}$/u), modelUrl: z.url().refine((value) => {
    const url = new URL(value); return url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.pathname === '/v1';
  }), instanceId: z.uuid(),
  cards: z.array(z.object({ version: z.enum(OPENING_CORE_VERSIONS), avatar: z.string().regex(/^opening-v\d+\.png$/u),
    name: z.string().min(1), primaryWorldbook: z.string().min(1) })).length(cards.length),
  sharedWorldbook: z.literal('开局 E2E 共享原书'), scenario: openingScenarioSchema,
  /** The Tavern and Helper versions the fixture was prepared from; absent in fixtures created before it was recorded. */
  pinned: z.object({ tavern: z.string().min(1), helper: z.string().min(1) }).optional(),
});
export type FixtureManifest = z.infer<typeof fixtureManifestSchema>;

export async function loadFixtureManifest(manifestPath: string): Promise<FixtureManifest> {
  const fixture = fixtureManifestSchema.parse(JSON.parse(await readFile(manifestPath, 'utf8')));
  const resolved = await import('node:fs/promises').then(({ realpath }) => realpath(fixture.root));
  if (!path.basename(resolved).startsWith('daoyuan-opening-tavern-')
    || path.resolve(fixture.runtime) !== path.join(fixture.root, 'runtime')
    || path.resolve(fixture.data) !== path.join(fixture.root, 'data')) throw new Error('Expected an isolated opening fixture.');
  return fixture;
}

/** The loopback port a fixture's Tavern listens on, from its URL. */
export function fixturePort(fixture: Pick<FixtureManifest, 'url'>): number {
  return Number(new URL(fixture.url).port);
}

export async function prepareTavernFixture(
  dependencies: string,
  modelUrl: string,
  scenario: OpeningScenario,
  options: Readonly<{ port?: number; tavernSource?: string; helperSource?: string }> = {},
): Promise<FixtureManifest> {
  const port = options.port ?? OPENING_TAVERN_PORT;
  const source = path.resolve(options.tavernSource ?? path.join(repositoryRoot, 'third-party/SillyTavern'));
  const pkg = z.object({ version: z.string(), dependencies: z.record(z.string(), z.string()) }).parse(JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8')));
  const dependencyOwner = z.object({ version: z.string() }).parse(JSON.parse(await readFile(path.join(dependencies, '../package.json'), 'utf8')));
  if (pkg.version !== OPENING_TAVERN_VERSION || dependencyOwner.version !== pkg.version) {
    throw new Error(`Expected SillyTavern ${OPENING_TAVERN_VERSION} source and its matching dependency installation.`);
  }
  for (const name of Object.keys(pkg.dependencies)) await stat(path.join(dependencies, name, 'package.json'));
  const root = await mkdtemp(path.join(tmpdir(), 'daoyuan-opening-tavern-'));
  const runtime = path.join(root, 'runtime'); const data = path.join(root, 'data');
  await mkdir(runtime); await mkdir(data);
  for (const item of ['src', 'public', 'default', 'server.js', 'package.json', 'webpack.config.js', 'plugins.js']) {
    await cp(path.join(source, item), path.join(runtime, item), { recursive: true,
      filter: (filename) => !filename.includes(`${path.sep}scripts${path.sep}extensions${path.sep}third-party`) });
  }
  await mkdir(path.join(runtime, 'plugins'));
  await symlink(path.resolve(dependencies), path.join(runtime, 'node_modules'), 'dir');
  const user = path.join(data, 'default-user');
  for (const directory of ['extensions/JS-Slash-Runner', 'characters', 'chats', 'worlds']) await mkdir(path.join(user, directory), { recursive: true });
  const helper = path.resolve(options.helperSource ?? path.join(repositoryRoot, 'third-party/JS-Slash-Runner'));
  for (const item of ['dist', 'lib', 'i18n', 'manifest.json']) await cp(path.join(helper, item), path.join(user, 'extensions/JS-Slash-Runner', item), { recursive: true });
  const helperManifest = object.parse(JSON.parse(await readFile(path.join(user, 'extensions/JS-Slash-Runner/manifest.json'), 'utf8')));
  helperManifest.auto_update = false;
  await writeFile(path.join(user, 'extensions/JS-Slash-Runner/manifest.json'), JSON.stringify(helperManifest));
  const config = path.join(root, 'config.yaml');
  await writeFile(config, JSON.stringify({
    dataRoot: data, port, listen: false, protocol: { ipv4: true, ipv6: false },
    browserLaunch: { enabled: false }, enableUserAccounts: false, enableServerPlugins: false,
    extensions: { enabled: true, autoUpdate: false, models: { autoDownload: false } },
    requestProxy: { enabled: false }, thumbnails: { enabled: false },
  }, null, 2));
  const settings = object.parse(JSON.parse(await readFile(path.join(source, 'default/content/settings.json'), 'utf8')));
  settings.firstRun = false; settings.main_api = 'openai'; settings.username = '开局验证';
  settings.power_user = { ...object.parse(settings.power_user), world_import_dialog: false,
    // Tavern generates nothing until it has connected to the selected API.
    auto_connect: true };
  settings.oai_settings = { ...object.parse(settings.oai_settings), chat_completion_source: 'custom',
    custom_url: modelUrl, custom_model: 'opening-fixture', stream_openai: false, reverse_proxy: '', proxy_password: '' };
  settings.extension_settings = { ...object.parse(settings.extension_settings),
    character_allowed_regex: cards.map((card) => card.avatar),
    // Pre-approve only the opening cards so native MVU/ZOD start without a prompt. Helper 4.9.x
    // keys consent by character name and 4.11+ by avatar, so both are listed; suites exercising
    // Helper's consent prompt must import cards under run-unique names and avatars.
    tavern_helper: { audio: { enabled: false }, render: { enabled: true },
      script: { enabled: { global: true, characters: cards.flatMap((card) => [card.avatar, card.name]), presets: [] },
        popuped: { characters: cards.flatMap((card) => [card.avatar, card.name]), presets: [] }, scripts: [] } },
  };
  await writeFile(path.join(user, 'settings.json'), JSON.stringify(settings));
  const fixture = fixtureManifestSchema.parse({ kind: 'daoyuan-opening-isolated-tavern', root, runtime, data, config,
    url: loopbackUrl(port), modelUrl, instanceId: randomUUID(), cards,
    sharedWorldbook: '开局 E2E 共享原书', scenario,
    pinned: { tavern: pkg.version, helper: z.object({ version: z.string() }).parse(helperManifest).version } });
  await writeFile(path.join(root, 'fixture.json'), JSON.stringify(fixture, null, 2));
  await mkdir(path.join(runtime, 'public/opening-e2e'));
  await writeFile(path.join(runtime, 'public/opening-e2e/identity.json'), JSON.stringify({ kind: fixture.kind, instanceId: fixture.instanceId }));
  return fixture;
}

export async function seedTavernFixture(fixture: FixtureManifest, input: unknown): Promise<void> {
  const regex = regexEntrySchemaV1.parse(input);
  const html = regex.replaceString;
  if (!html.includes('daoyuan-character-creator')) throw new Error('Expected the actual compiled character creator Regex HTML.');
  const parser = await import(pathToFileURL(path.join(fixture.runtime, 'src/character-card-parser.js')).href);
  const writeCard = z.custom<(image: Buffer, data: string) => Buffer>((value) => typeof value === 'function').parse(parser.write);
  const image = await readFile(path.join(fixture.runtime, 'default/content/default_Seraphina.png'));
  const user = path.join(fixture.data, 'default-user');
  const shared = { fixtureRootExtension: { retained: '保留根扩展' }, entries: {
    '9': { uid: 9, displayIndex: 0, comment: '共享原文', content: '两份聊天共有的原始设定，必须完整保留。',
      constant: true, selective: false, key: [], keysecondary: [], disable: false, position: 0,
      order: 100, depth: 4, role: 0, probability: 100, useProbability: true,
      excludeRecursion: false, preventRecursion: false, delayUntilRecursion: false,
      sticky: null, cooldown: null, delay: null, extra: { untouchedPluginValue: ['不得改变', 17] } },
  } };
  await writeFile(path.join(user, 'worlds', `${fixture.sharedWorldbook}.json`), JSON.stringify(shared));
  await writeFile(path.join(fixture.root, 'shared-baseline.json'), JSON.stringify(shared));
  for (const descriptor of fixture.cards) {
    const card = object.parse(JSON.parse(await readFile(catalogDataCardSourcePath(descriptor.version), 'utf8')));
    const data = object.parse(card.data); const extensions = object.parse(data.extensions);
    const regexes = z.array(object).parse(extensions.regex_scripts);
    const creator = regexes.filter((entry) => entry.scriptName === '开局创造人物2');
    if (creator.length !== 1) throw new Error('Expected one source creator Regex.');
    regexes[regexes.indexOf(creator[0]!)] = regex;
    extensions.regex_scripts = regexes; extensions.world = descriptor.primaryWorldbook;
    const helper = object.parse(extensions.tavern_helper);
    helper.scripts = z.array(object).parse(helper.scripts).map((script) => ({ ...script, enabled: script.name === 'MVU' || script.name === 'ZOD' }));
    extensions.tavern_helper = helper; data.extensions = extensions; card.data = data; card.chat = 'opening-visual'; card.name = data.name;
    await writeFile(path.join(user, 'characters', descriptor.avatar), writeCard(image, JSON.stringify(card)));
    const directory = path.join(user, 'chats', descriptor.avatar.replace(/\.png$/u, ''));
    await mkdir(directory, { recursive: true });
    for (const name of ['opening-fixed', 'opening-generated', 'opening-control', 'opening-visual', 'opening-recovery', 'opening-timed-metadata', 'opening-extra-model', 'opening-tool-call']) {
      const header = { user_name: 'unused', character_name: 'unused', chat_metadata: { integrity: randomUUID(), world_info: fixture.sharedWorldbook } };
      const extra = { e2e_preserved: '保留消息扩展' };
      const message = { name: descriptor.name, is_user: false, is_system: false, send_date: '2026-09-06T00:00:00.000Z',
        mes: '[重塑仙缘]', swipe_id: 1, swipes: ['备用开场保持原样。', '[重塑仙缘]'],
        variables: [{ untouchedAlternative: { fixture: fixture.instanceId } }, { stat_data: {}, e2e_preserved: { fixture: fixture.instanceId } }],
        swipe_info: [
          { send_date: '2026-09-05T00:00:00.000Z', gen_started: '2026-09-05T00:00:01.000Z', extra: { inactiveSwipe: '保留另一开场扩展' } },
          { send_date: '2026-09-06T00:00:00.000Z', extra, activeMetadata: '保留当前分支元数据' },
        ], extra };
      await writeFile(path.join(directory, `${name}.jsonl`), `${JSON.stringify(header)}\n${JSON.stringify(message)}\n`);
    }
  }
  await writeFile(path.join(fixture.root, 'compiled-regex.json'), JSON.stringify(regex));
}
