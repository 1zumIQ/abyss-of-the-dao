import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import type { ConcreteVersionKey as VersionKey } from '@daoyuan/catalog/versioning';
import { TERM_SUMMARY_PROMPT_VERSION } from './term-summary-prompt';
import {
  diagnoseTermSummary,
  formatTermSummaryProgressLine,
  generateTermSummaries,
  loadDaoyuanToolingEnv,
  openAiCompatibleLlmClient,
  parseGenerateTermSummaryArgs,
  termSummaryOutputPath,
  termSummarySourceHash,
  type TermSummaryFile,
  type TermSummaryLlmClient,
} from './generate-term-summaries';

const fixtureNow = new Date('2026-07-07T00:00:00.000Z');

describe('loadDaoyuanToolingEnv', () => {
  it('loads root .env.local before .env while preserving process overrides', () => {
    const root = makeTempRoot();
    const localKey = 'DAOYUAN_TEST_LOCAL_ENV_PRECEDENCE';
    const fallbackKey = 'DAOYUAN_TEST_ENV_FALLBACK';
    const processKey = 'DAOYUAN_TEST_PROCESS_ENV_PRECEDENCE';
    const previousProcessValue = process.env[processKey];

    fs.writeFileSync(path.join(root, '.env'), [
      `${localKey}=base`,
      `${fallbackKey}=fallback`,
      `${processKey}=base`,
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(root, '.env.local'), [
      `${localKey}=local`,
      `${processKey}=local`,
      '',
    ].join('\n'));
    delete process.env[localKey];
    delete process.env[fallbackKey];
    process.env[processKey] = 'process';

    try {
      loadDaoyuanToolingEnv(root);
      expect(process.env[localKey]).toBe('local');
      expect(process.env[fallbackKey]).toBe('fallback');
      expect(process.env[processKey]).toBe('process');
    } finally {
      delete process.env[localKey];
      delete process.env[fallbackKey];
      if (previousProcessValue === undefined) delete process.env[processKey];
      else process.env[processKey] = previousProcessValue;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

const baseCharacter: CharacterRecord = {
  id: 1,
  name: '苏灿灿',
  aliases: ['天命中二病少女'],
  enabled: true,
  sourceComment: '',
  description: '天命中二病少女',
  identity: '',
  position: '',
  appearance: '',
  personality: '',
  ability: '',
  deeds: '',
  affiliation: '散修',
  gender: '女',
  world: '玄天界',
  realm: '筑基期',
  realmTier: '筑基期',
  rawText: '苏灿灿，自称天命所归的中二病少女。',
  image: '',
};

const baseLore: LoreRecord = {
  id: 10,
  category: '境界体系',
  title: '境界',
  keys: ['炼气期', '筑基期'],
  enabled: true,
  sourceComment: '',
  rawText: '境界体系用于描述修为层次。\n\n第二段不应进入短摘要。',
};

const secondCharacter: CharacterRecord = {
  ...baseCharacter,
  id: 2,
  name: '海伊',
  aliases: [],
  description: '广寒宫弟子，寡言而谨慎。',
  rawText: '海伊，广寒宫弟子，寡言而谨慎。',
};

const secondLore: LoreRecord = {
  ...baseLore,
  id: 27,
  category: '地点',
  title: '中央神州',
  keys: ['中央神州'],
  rawText: '中央神州是玄天界中央的人族大陆。\n\n第二段不应进入短摘要。',
};

function makeTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-term-summary-'));
}

function writeDataset(
  root: string,
  version: VersionKey,
  characters: CharacterRecord[] = [baseCharacter],
  loreEntries: LoreRecord[] = [baseLore],
): void {
  const datasetRoot = path.join(root, 'generated', 'catalog', version);
  fs.mkdirSync(path.join(datasetRoot, 'characters'), { recursive: true });
  fs.mkdirSync(path.join(datasetRoot, 'lore'), { recursive: true });
  fs.writeFileSync(path.join(datasetRoot, 'index.json'), `${JSON.stringify({
    schemaVersion: 1,
    sourceVersion: version,
    generatedAt: '2026-07-05T05:11:44.000Z',
    stats: {},
    characters: characters.map((character) => ({ id: character.id, name: character.name, aliases: character.aliases })),
  }, null, 2)}\n`);
  for (const character of characters) {
    fs.writeFileSync(path.join(datasetRoot, 'characters', `${character.id}.json`), `${JSON.stringify({ character }, null, 2)}\n`);
  }
  fs.writeFileSync(path.join(datasetRoot, 'lore', 'index.json'), `${JSON.stringify({
    schemaVersion: 1,
    sourceVersion: version,
    generatedAt: '2026-07-05T05:11:44.000Z',
    stats: {},
    entries: loreEntries.map((entry) => ({ id: entry.id, title: entry.title })),
  }, null, 2)}\n`);
  for (const entry of loreEntries) {
    fs.writeFileSync(path.join(datasetRoot, 'lore', `${entry.id}.json`), `${JSON.stringify({ entry }, null, 2)}\n`);
  }
}

function readSummaryFile(root: string, version: VersionKey): TermSummaryFile {
  return JSON.parse(fs.readFileSync(termSummaryOutputPath(root, version), 'utf8')) as TermSummaryFile;
}

describe('parseGenerateTermSummaryArgs', () => {
  it('defaults --no-llm to all concrete versions', () => {
    expect(parseGenerateTermSummaryArgs(['--no-llm']).versions).toEqual(['v49', 'v50', 'v51', 'v52']);
  });

  it('requires an explicit target for LLM generation', () => {
    expect(() => parseGenerateTermSummaryArgs([])).toThrow('LLM generation requires --all or --version');
  });

  it('parses --ignore-existing-summaries', () => {
    expect(parseGenerateTermSummaryArgs([
      '--version',
      'v52',
      '--force',
      '--ignore-existing-summaries',
    ])).toMatchObject({
      versions: ['v52'],
      force: true,
      ignoreExistingSummaries: true,
    });
  });

  it('parses repeated --record-id values', () => {
    expect(parseGenerateTermSummaryArgs([
      '--version',
      'v52',
      '--record-id',
      'character:海伊',
      '--record-id=lore:功法神通:162',
    ])).toMatchObject({
      versions: ['v52'],
      recordIds: ['character:海伊', 'lore:功法神通:162'],
    });
  });
});

describe('term summary source hashes', () => {
  it('ignore non-semantic image fields and change when raw text changes', () => {
    const source = { kind: 'character' as const, value: baseCharacter };
    const imageChanged = {
      kind: 'character' as const,
      value: {
        ...baseCharacter,
        image: 'https://example.com/new.webp',
      },
    };
    const rawTextChanged = {
      kind: 'character' as const,
      value: {
        ...baseCharacter,
        rawText: `${baseCharacter.rawText}\n新增公开设定。`,
      },
    };

    expect(termSummarySourceHash(source)).toBe(termSummarySourceHash(imageChanged));
    expect(termSummarySourceHash(source)).not.toBe(termSummarySourceHash(rawTextChanged));
  });
});

describe('diagnoseTermSummary', () => {
  it('flags long, templated, spoiler-like, vague, and title-expanded summaries', () => {
    expect(diagnoseTermSummary('境界体系用于描述修为层次，包含炼气筑基金丹元婴化神炼虚合体大乘渡劫等完整细则。', '境界')).toContain('over_max_chars');
    expect(diagnoseTermSummary('系统强制指令：{{user}} 必须执行', '机遇')).toEqual(expect.arrayContaining([
      'contains_template_syntax',
      'contains_system_prompt_text',
    ]));
    expect(diagnoseTermSummary('实为幕后傀儡的隐藏身份', '白疏影')).toContain('possibly_sensitive_or_spoiler');
    expect(diagnoseTermSummary('关于境界体系的说明。', '境界')).toEqual(expect.arrayContaining([
      'looks_like_title_expansion',
      'vague_wiki_summary',
    ]));
  });
});

describe('generateTermSummaries', () => {
  it('writes no-llm baseline files from current term-index summaries', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52');

    try {
      await generateTermSummaries({
        versions: ['v52'],
        noLlm: true,
        datasetRoot,
        outputRoot,
        now: () => fixtureNow,
      });

      const file = readSummaryFile(outputRoot, 'v52');
      expect(file).toMatchObject({
        schemaVersion: 1,
        version: 'v52',
        promptVersion: TERM_SUMMARY_PROMPT_VERSION,
        maxSummaryChars: 36,
        generatedAt: '2026-07-05T05:11:44.000Z',
      });
      expect(file.records['character:苏灿灿']).toMatchObject({
        kind: 'character',
        title: '苏灿灿',
        summary: '天命中二病少女',
        model: null,
        generatedBy: 'no-llm-baseline',
        updatedAt: '2026-07-05T05:11:44.000Z',
        qualityIssues: [],
      });
      expect(file.records['lore:境界体系:10']).toMatchObject({
        kind: 'lore',
        title: '境界',
        summary: '境界体系 · 境界体系用于描述修为层次。',
        generatedBy: 'no-llm-baseline',
      });
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('uses a mocked LLM client and writes validated LLM summaries', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52', [baseCharacter], []);
    const llmClient = jest.fn<TermSummaryLlmClient>().mockResolvedValue({
      summary: '天命中二病少女',
      model: 'mock-model',
    });

    try {
      await generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        llmClient,
        now: () => fixtureNow,
      });

      const file = readSummaryFile(outputRoot, 'v52');
      expect(llmClient).toHaveBeenCalledWith(expect.objectContaining({
        version: 'v52',
        existingSummary: '天命中二病少女',
        publicContext: expect.objectContaining({
          affiliation: '散修',
          world: '玄天界',
        }),
        fullDetailSource: baseCharacter.rawText,
        attempt: 0,
      }));
      expect(file.records['character:苏灿灿']).toMatchObject({
        summary: '天命中二病少女',
        model: 'mock-model',
        generatedBy: 'llm',
        updatedAt: '2026-07-07T00:00:00.000Z',
        qualityIssues: [],
      });
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('reports each processed record and refreshes the output file incrementally', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52');
    const llmClient = jest.fn<TermSummaryLlmClient>()
      .mockResolvedValueOnce({ summary: '天命中二病少女', model: 'mock-model' })
      .mockResolvedValueOnce({ summary: '修士修为阶位体系', model: 'mock-model' });
    const recordEvents: Array<{ recordId: string; action: string; written: boolean }> = [];
    const snapshots: TermSummaryFile[] = [];

    try {
      await generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        llmClient,
        now: () => fixtureNow,
        concurrency: 1,
        progressiveWrite: true,
        onProgress: (event) => {
          if (event.type !== 'record') return;
          recordEvents.push({
            recordId: event.recordId,
            action: event.action,
            written: event.written,
          });
          snapshots.push(readSummaryFile(outputRoot, 'v52'));
        },
      });

      expect(recordEvents).toEqual([
        { recordId: 'character:苏灿灿', action: 'generated', written: true },
        { recordId: 'lore:境界体系:10', action: 'generated', written: true },
      ]);
      expect(snapshots[0].records['character:苏灿灿']).toMatchObject({
        summary: '天命中二病少女',
        generatedBy: 'llm',
      });
      expect(snapshots[0].records['lore:境界体系:10']).toBeUndefined();
      expect(snapshots[1].records['lore:境界体系:10']).toMatchObject({
        summary: '修士修为阶位体系',
        generatedBy: 'llm',
      });
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('formats record progress as a single terminal line', () => {
    expect(formatTermSummaryProgressLine({
      type: 'record',
      version: 'v52',
      outputPath: '/tmp/v52.json',
      recordId: 'character:苏灿灿',
      kind: 'character',
      title: '苏灿灿',
      index: 1,
      total: 2,
      action: 'generated',
      summary: '天命中二病少女',
      changedCount: 1,
      skippedCount: 0,
      written: true,
    })).toBe('v52 1/2 generated character 苏灿灿 -> 天命中二病少女 [written, changed=1, skipped=0]');
  });

  it('retries invalid LLM summaries at most twice', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52', [baseCharacter], []);
    const llmClient = jest.fn<TermSummaryLlmClient>()
      .mockResolvedValueOnce({ summary: '关于苏灿灿的说明。', model: 'mock-model' })
      .mockResolvedValueOnce({ summary: '系统强制指令：{{user}}', model: 'mock-model' })
      .mockResolvedValueOnce({ summary: '这是一段非常非常非常非常非常非常非常非常非常非常非常非常非常非常非常非常非常长的描述', model: 'mock-model' });

    try {
      await expect(generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        llmClient,
        now: () => fixtureNow,
      })).rejects.toThrow('LLM summary failed validation after retries');
      expect(llmClient).toHaveBeenCalledTimes(3);
      expect(llmClient).toHaveBeenLastCalledWith(expect.objectContaining({
        attempt: 2,
        validationIssues: expect.arrayContaining(['contains_template_syntax']),
      }));
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('skips valid locked summaries unless force-locked is enabled', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52', [baseCharacter], []);
    await generateTermSummaries({
      versions: ['v52'],
      noLlm: true,
      datasetRoot,
      outputRoot,
      now: () => fixtureNow,
    });
    const file = readSummaryFile(outputRoot, 'v52');
    file.records['character:苏灿灿'] = {
      ...file.records['character:苏灿灿'],
      generatedBy: 'manual',
      locked: true,
      summary: '天命中二病少女',
      qualityIssues: [],
    };
    fs.writeFileSync(termSummaryOutputPath(outputRoot, 'v52'), `${JSON.stringify(file, null, 2)}\n`);
    const llmClient = jest.fn<TermSummaryLlmClient>().mockResolvedValue({
      summary: '散修少女，自称天命所归。',
      model: 'mock-model',
    });

    try {
      await generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        llmClient,
        now: () => fixtureNow,
      });
      expect(llmClient).not.toHaveBeenCalled();
      expect(readSummaryFile(outputRoot, 'v52').records['character:苏灿灿'].summary).toBe('天命中二病少女');

      await generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        llmClient,
        forceLocked: true,
        now: () => fixtureNow,
      });
      expect(llmClient).toHaveBeenCalledTimes(1);
      expect(readSummaryFile(outputRoot, 'v52').records['character:苏灿灿'].summary).toBe('散修少女，自称天命所归。');
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('ignores prior summaries, locks, and baseline context when requested', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52', [baseCharacter], []);
    await generateTermSummaries({
      versions: ['v52'],
      noLlm: true,
      datasetRoot,
      outputRoot,
      now: () => fixtureNow,
    });
    const file = readSummaryFile(outputRoot, 'v52');
    file.records['character:苏灿灿'] = {
      ...file.records['character:苏灿灿'],
      generatedBy: 'manual',
      locked: true,
      summary: '人工锁定旧摘要',
      qualityIssues: [],
    };
    fs.writeFileSync(termSummaryOutputPath(outputRoot, 'v52'), `${JSON.stringify(file, null, 2)}\n`);
    const llmClient = jest.fn<TermSummaryLlmClient>().mockResolvedValue({
      summary: '散修少女，自称天命所归。',
      model: 'mock-model',
    });

    try {
      await generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        llmClient,
        ignoreExistingSummaries: true,
        now: () => fixtureNow,
      });

      expect(llmClient).toHaveBeenCalledTimes(1);
      expect(llmClient).toHaveBeenCalledWith(expect.objectContaining({
        existingSummary: '',
      }));
      expect(readSummaryFile(outputRoot, 'v52').records['character:苏灿灿']).toMatchObject({
        summary: '散修少女，自称天命所归。',
        generatedBy: 'llm',
      });
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('prefers the later version reuse candidate over the current-version baseline', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v49', [baseCharacter], []);
    writeDataset(datasetRoot, 'v52', [baseCharacter], []);
    await generateTermSummaries({
      versions: ['v49', 'v52'],
      noLlm: true,
      datasetRoot,
      outputRoot,
      now: () => fixtureNow,
    });

    const v52File = readSummaryFile(outputRoot, 'v52');
    v52File.records['character:苏灿灿'] = {
      ...v52File.records['character:苏灿灿'],
      summary: '散修少女，自称天命所归。',
      model: 'mock-model',
      generatedBy: 'llm',
      updatedAt: fixtureNow.toISOString(),
      qualityIssues: [],
    };
    fs.writeFileSync(termSummaryOutputPath(outputRoot, 'v52'), `${JSON.stringify(v52File, null, 2)}\n`);

    const llmClient = jest.fn<TermSummaryLlmClient>().mockResolvedValue({
      summary: '不应触发',
      model: 'unexpected-model',
    });

    try {
      await generateTermSummaries({
        versions: ['v49'],
        datasetRoot,
        outputRoot,
        llmClient,
        now: () => fixtureNow,
      });

      expect(llmClient).not.toHaveBeenCalled();
      expect(readSummaryFile(outputRoot, 'v49').records['character:苏灿灿']).toMatchObject({
        summary: '散修少女，自称天命所归。',
        generatedBy: 'llm',
        copiedFrom: 'v52',
      });
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('processes only selected record ids and preserves the rest of the file', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52', [baseCharacter, secondCharacter], [baseLore, secondLore]);
    await generateTermSummaries({
      versions: ['v52'],
      noLlm: true,
      datasetRoot,
      outputRoot,
      now: () => fixtureNow,
    });
    const llmClient = jest.fn<TermSummaryLlmClient>()
      .mockResolvedValueOnce({ summary: '散修少女，自称天命所归。', model: 'mock-model' })
      .mockResolvedValueOnce({ summary: '玄天界中央的人族大陆', model: 'mock-model' });

    try {
      await generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        llmClient,
        recordIds: ['character:苏灿灿', 'lore:地点:27'],
        now: () => fixtureNow,
      });

      expect(llmClient).toHaveBeenCalledTimes(2);
      expect(llmClient).toHaveBeenNthCalledWith(1, expect.objectContaining({
        record: expect.objectContaining({ id: 'character:苏灿灿' }),
      }));
      expect(llmClient).toHaveBeenNthCalledWith(2, expect.objectContaining({
        record: expect.objectContaining({ id: 'lore:地点:27' }),
      }));

      const file = readSummaryFile(outputRoot, 'v52');
      expect(Object.keys(file.records)).toHaveLength(4);
      expect(file.records['character:苏灿灿']).toMatchObject({
        summary: '散修少女，自称天命所归。',
        generatedBy: 'llm',
      });
      expect(file.records['lore:地点:27']).toMatchObject({
        summary: '玄天界中央的人族大陆',
        generatedBy: 'llm',
      });
      expect(file.records['character:海伊']).toMatchObject({
        summary: '广寒宫弟子，寡言而谨慎。',
        generatedBy: 'no-llm-baseline',
      });
      expect(file.records['lore:境界体系:10']).toMatchObject({
        summary: '境界体系 · 境界体系用于描述修为层次。',
        generatedBy: 'no-llm-baseline',
      });
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('fails when a requested record id is missing from the selected versions', async () => {
    const datasetRoot = makeTempRoot();
    const outputRoot = makeTempRoot();
    writeDataset(datasetRoot, 'v52');

    try {
      await expect(generateTermSummaries({
        versions: ['v52'],
        datasetRoot,
        outputRoot,
        recordIds: ['character:不存在'],
        llmClient: jest.fn<TermSummaryLlmClient>(),
        now: () => fixtureNow,
      })).rejects.toThrow('Unknown record ids for selected versions: character:不存在');
    } finally {
      fs.rmSync(datasetRoot, { recursive: true, force: true });
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });
});

describe('openAiCompatibleLlmClient', () => {
  it('constructs a Chat Completions request with DAOYUAN env names', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'mock-model',
        choices: [{ message: { content: '{"summary":"天命中二病少女"}' } }],
      }),
    } as Response);
    const client = openAiCompatibleLlmClient({
      DAOYUAN_OPENAI_API_KEY: 'secret-key',
      DAOYUAN_OPENAI_BASE_URL: 'https://llm.example.com',
      DAOYUAN_OPENAI_MODEL: 'mock-model',
    }, fetchMock);

    await expect(client({
      version: 'v52',
      record: {
        id: 'character:苏灿灿',
        kind: 'character',
        title: '苏灿灿',
        terms: ['苏灿灿'],
        summary: '天命中二病少女',
        href: 'https://example.com',
        embedHref: 'https://example.com/embed',
      },
      existingSummary: '天命中二病少女',
      publicContext: { affiliation: '散修' },
      fullDetailSource: '苏灿灿，自称天命所归的中二病少女。',
      attempt: 0,
    })).resolves.toEqual({
      summary: '天命中二病少女',
      model: 'mock-model',
    });

    expect(fetchMock).toHaveBeenCalledWith('https://llm.example.com/v1/chat/completions', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({
        Authorization: 'Bearer secret-key',
        'Content-Type': 'application/json',
      }),
    }));
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as {
      model?: string;
      reasoning_effort?: unknown;
      response_format?: unknown;
      messages?: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe('mock-model');
    expect(body.reasoning_effort).toBe('xhigh');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages?.[0]?.role).toBe('system');
    expect(body.messages?.[1]?.role).toBe('user');
    expect(JSON.parse(body.messages?.[1]?.content ?? '{}')).toMatchObject({
      version: 'v52',
      title: '苏灿灿',
      existingSummary: '天命中二病少女',
    });
  });

  it('allows DAOYUAN_OPENAI_REASONING_EFFORT to override the default effort', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'mock-model',
        choices: [{ message: { content: '{"summary":"修士修为阶位体系"}' } }],
      }),
    } as Response);
    const client = openAiCompatibleLlmClient({
      DAOYUAN_OPENAI_API_KEY: 'secret-key',
      DAOYUAN_OPENAI_BASE_URL: 'https://llm.example.com',
      DAOYUAN_OPENAI_MODEL: 'mock-model',
      DAOYUAN_OPENAI_REASONING_EFFORT: 'high',
    }, fetchMock);

    await client({
      version: 'v52',
      record: {
        id: 'lore:境界体系:10',
        kind: 'lore',
        title: '境界',
        terms: ['境界'],
        summary: '修士修为阶位体系',
        href: 'https://example.com',
        embedHref: 'https://example.com/embed',
      },
      existingSummary: '境界体系 · 核心规则：境界序列',
      publicContext: { category: '境界体系' },
      fullDetailSource: '境界体系用于描述修为层次。',
      attempt: 0,
    });

    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as {
      reasoning_effort?: unknown;
    };
    expect(body.reasoning_effort).toBe('high');
  });
});
