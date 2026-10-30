import 'server-only';

import { tool } from 'ai';
import { z } from 'zod';

import {
  skills,
  Think,
  type ToolCallContext,
  type ToolCallDecision,
  type TurnConfig,
  type TurnContext,
} from '@cloudflare/think';

import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import type { ScriptReviewAgentSettings } from '@daoyuan/script-review/domain/agent-settings';
import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import { SCRIPT_REVIEW_TAVERN_HELPER } from '@daoyuan/script-review/domain/references';
import {
  SCRIPT_REVIEW_AGENT_INSTRUCTIONS,
  SCRIPT_REVIEW_MATERIAL_ROOTS,
  SCRIPT_REVIEW_SKILL,
  SCRIPT_REVIEW_SKILL_ENTRY,
  SCRIPT_REVIEW_SKILLS_ROOT,
  checkScriptReviewAgentAnswer,
  SCRIPT_REVIEW_ANSWER_CHECK_TOOL,
  scriptReviewAgentToolAllowed,
  scriptReviewProjectDocumentsRevision,
  type ScriptReviewAgentAnswerContext,
  type ScriptReviewAgentFile,
  type ScriptReviewAgentViewReader,
} from '@daoyuan/script-review/workflow/agent-review';
import {
  SCRIPT_REVIEW_DERIVED_VIEW_ROOT,
  SCRIPT_REVIEW_MATERIALS_ROOT,
  scriptReviewDerivedViewPath,
} from '@daoyuan/script-review/workflow/sandbox';
import {
  SCRIPT_REVIEW_MODEL_REQUEST_RETRY,
  type ScriptReviewDerivedView,
} from '@daoyuan/script-review/workflow/stages';

import { createScriptReviewAgentModel } from './script-review-agent-model';
import {
  readScriptReviewTavernHelperManifest,
  scriptReviewTavernHelperSkillPrefix,
} from './script-review-references';

// Named explicitly: the SDK otherwise derives the Agent binding from the
// class name, which bundling need not preserve.
const SCRIPT_REVIEW_AGENT_BINDING = 'WORKSHOP_SCRIPT_REVIEW_AGENT';
const SCRIPT_REVIEW_WORKFLOW_BINDING = 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW';
/** Where the Agent keeps the settings its review turn uses, fixed when the materials are prepared. */
const SETTINGS_KEY = 'script-review:settings';
/** Where the Agent keeps what its answer is checked against, fixed with the settings. */
const ANSWER_CONTEXT_KEY = 'script-review:answer-context';
/** Reference files fetched from the private bucket at once. */
const REFERENCE_READS = 8;

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: unknown }).code === 'ENOENT';
}

/** A normalized relative path, which cannot leave the directory it is joined to. */
function relativePath(path: string): string {
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part.includes('\0'))) {
    throw new Error(`Refusing the Script Review workspace path ${JSON.stringify(path)}`);
  }
  return path;
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

/**
 * One Agent per analysis attempt, addressed by the attempt ID. It starts the
 * attempt's analysis Workflow with the Agent context `ThinkWorkflow` needs;
 * the Workflow, not the Agent, runs the stages and settles the attempt. Its
 * workspace holds the attempt's review material: derived views, the verified
 * submission and evidence, and the trusted Tavern Helper references. A review
 * turn may only read and search them with the model and budget the attempt
 * snapshotted when its analysis started.
 */
export class WorkshopScriptReviewAgent extends Think<CloudflareEnv> {
  // Projects skills into the workspace, where file tools also reach them.
  override skillWorkspace = { onConflict: 'replace' as const };
  // Session replay in the Agents dashboard. Traces then hold submitted source, as the spec's retention table records.
  override storeMessages = true;
  override storeTools = true;

  async startAnalysis(attemptId: string, workflowRunId: string): Promise<string> {
    try {
      return await this.runWorkflow(
        SCRIPT_REVIEW_WORKFLOW_BINDING,
        scriptReviewWorkflowInputCodec.encode({ attemptId }),
        { id: workflowRunId, agentBinding: SCRIPT_REVIEW_AGENT_BINDING, metadata: { attemptId } },
      );
    } catch (error) {
      // A redelivered dispatch finds the run that an earlier start created.
      if (this.getWorkflow(workflowRunId) !== undefined) return workflowRunId;
      throw error;
    }
  }

  async clearDerivedViews(): Promise<void> {
    await this.workspace.fs.rm(SCRIPT_REVIEW_DERIVED_VIEW_ROOT, { recursive: true, force: true });
  }

  async writeDerivedView(view: ScriptReviewDerivedView, code: string): Promise<void> {
    const path = scriptReviewDerivedViewPath(view);
    await this.workspace.fs.mkdir(parentOf(path), { recursive: true });
    await this.workspace.fs.writeFile(path, code);
  }

  async readDerivedView(view: ScriptReviewDerivedView): Promise<string | null> {
    try {
      return await this.workspace.fs.readFile(scriptReviewDerivedViewPath(view), 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
  }

  /**
   * Replaces the attempt's review materials, copies the pinned Tavern Helper
   * snapshot into the workspace and fixes the settings the review turn uses.
   * Replays write the same files again.
   */
  async prepareReview(input: Readonly<{
    settings: ScriptReviewAgentSettings;
    answerContext: ScriptReviewAgentAnswerContext;
    files: readonly ScriptReviewAgentFile[];
  }>): Promise<void> {
    const { fs } = this.workspace;
    for (const { path } of input.files) {
      if (!SCRIPT_REVIEW_MATERIAL_ROOTS.has(relativePath(path).split('/')[0]!)) {
        throw new Error(`Refusing the Script Review material path ${JSON.stringify(path)}`);
      }
    }
    for (const root of SCRIPT_REVIEW_MATERIAL_ROOTS) {
      await fs.rm(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${root}`, { recursive: true, force: true });
    }
    for (const { path, content } of input.files) {
      const target = `${SCRIPT_REVIEW_MATERIALS_ROOT}/${path}`;
      await fs.mkdir(parentOf(target), { recursive: true });
      await fs.writeFile(target, content);
    }
    await this.seedTavernHelper();
    await this.ctx.storage.put(SETTINGS_KEY, input.settings);
    await this.ctx.storage.put(ANSWER_CONTEXT_KEY, input.answerContext);
  }

  /**
   * Releases the attempt's Agent once its analysis is settled: the review
   * materials, references, conversation and settings all go with its storage.
   * Destroying aborts the object, so it runs on the Agent's own alarm and this
   * call returns first; a repeated release schedules it once.
   */
  async releaseReview(): Promise<void> {
    await this.schedule(0, 'destroy', undefined, { idempotent: true });
  }

  /** The trusted skills: the bundled review skill and the uploaded Tavern Helper snapshot. */
  override async getSkills() {
    return [
      skills.fromManifest({
        id: SCRIPT_REVIEW_SKILL,
        fingerprint: await scriptReviewProjectDocumentsRevision(),
        skills: [SCRIPT_REVIEW_SKILL_ENTRY],
      }),
      skills.r2(this.env.WORKSHOP_PRIVATE_OBJECTS, {
        id: SCRIPT_REVIEW_TAVERN_HELPER.skill,
        prefix: buildScriptReviewReferencePrefix(SCRIPT_REVIEW_TAVERN_HELPER.revision),
        skills: [SCRIPT_REVIEW_TAVERN_HELPER.skill],
      }),
    ];
  }

  /** The Workflow's answer checks, offered so a draft can pass them before it is given. */
  override getTools() {
    return {
      [SCRIPT_REVIEW_ANSWER_CHECK_TOOL]: tool({
        description: 'Runs the checks your final answer must pass on a draft of it, and shows the code each comment cites.',
        inputSchema: z.object({ answer: z.record(z.string(), z.unknown()).describe('The complete draft answer') }),
        execute: ({ answer }) => this.checkAnswer(answer),
      }),
    };
  }

  private async checkAnswer(answer: unknown) {
    const context = await this.ctx.storage.get<ScriptReviewAgentAnswerContext>(ANSWER_CONTEXT_KEY);
    if (context === undefined) throw new Error('The Script Review Agent has no prepared review');
    const readView: ScriptReviewAgentViewReader = async (entryId, view) => {
      if (view.kind === 'derived') {
        const known = context.derivedViews.find((candidate) => (
          candidate.entryId === entryId && candidate.derivedViewId === view.derivedViewId
        ));
        return known === undefined ? null : this.readDerivedView(known);
      }
      try {
        return await this.workspace.fs.readFile(`${SCRIPT_REVIEW_MATERIALS_ROOT}/scripts/${relativePath(entryId)}/source.txt`, 'utf8');
      } catch (error) {
        if (isMissingFile(error)) return null;
        throw error;
      }
    };
    return checkScriptReviewAgentAnswer(answer, context, readView);
  }

  /** Standing instructions, kept apart from submitted material and fixed for every turn. */
  override configureContext() {
    return [{
      label: 'script_review_instructions',
      description: 'The Script Review Agent instructions',
      provider: { get: async () => SCRIPT_REVIEW_AGENT_INSTRUCTIONS },
    }];
  }

  override async beforeTurn(turn: TurnContext): Promise<TurnConfig> {
    const settings = await this.ctx.storage.get<ScriptReviewAgentSettings>(SETTINGS_KEY);
    if (settings === undefined) throw new Error('The Script Review Agent has no prepared review');
    const { model, providerOptions } = await createScriptReviewAgentModel(this.env, settings, { attemptId: this.name });
    return {
      model,
      // Only reading tools are offered, whatever the materials say; Think adds its final-answer tool.
      activeTools: Object.keys(turn.tools).filter(scriptReviewAgentToolAllowed),
      maxSteps: settings.maxSteps,
      // Retries beyond the first attempt. A reply lost mid-stream is the Workflow's to retry.
      maxRetries: SCRIPT_REVIEW_MODEL_REQUEST_RETRY.maxAttempts - 1,
      providerOptions,
      // Traces otherwise name the Agent after its minified class, a new name each build.
      telemetry: { functionId: 'WorkshopScriptReviewAgent' },
    };
  }

  /** A model can still emit a call to a tool it was not offered; that call never runs. */
  override beforeToolCall(call: ToolCallContext): ToolCallDecision | undefined {
    if (scriptReviewAgentToolAllowed(call.toolName)) return undefined;
    return { action: 'block', reason: `The review Agent cannot use ${call.toolName}` };
  }

  /** Copies the pinned snapshot's resources beside its projected `SKILL.md`, so file tools search them. */
  private async seedTavernHelper(): Promise<void> {
    const bucket = this.env.WORKSHOP_PRIVATE_OBJECTS;
    const manifest = await readScriptReviewTavernHelperManifest(bucket);
    if (manifest === null) throw new Error('The Tavern Helper reference snapshot is not available');
    const source = scriptReviewTavernHelperSkillPrefix();
    const target = `${SCRIPT_REVIEW_SKILLS_ROOT}/${manifest.skill}`;
    const pending = [...manifest.resources];
    await Promise.all(Array.from({ length: REFERENCE_READS }, async () => {
      for (let resource = pending.shift(); resource !== undefined; resource = pending.shift()) {
        const object = await bucket.get(`${source}${relativePath(resource)}`);
        if (object === null) throw new Error(`The Tavern Helper reference ${resource} is missing`);
        const path = `${target}/${resource}`;
        await this.workspace.fs.mkdir(parentOf(path), { recursive: true });
        await this.workspace.fs.writeFile(path, await object.text());
      }
    }));
  }
}
