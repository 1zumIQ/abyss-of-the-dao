'use client';

import { Check, CircleDashed, FileCheck2, GitBranch, Minus, Shuffle, X, type LucideIcon } from 'lucide-react';

import { useTranslations } from '@daoyuan/i18n/react';
import type { ScriptReviewAnalysisStage } from '@daoyuan/script-review/domain/attempt';
import type { ScriptReviewReportBody, ScriptReviewStageRow } from '@daoyuan/script-review/domain/report-view';
import { Badge } from '@daoyuan/ui/badge';

import { scriptReviewMessages } from './messages';
import { RecordedText, ReportCard, useScoreFormat } from './ReportParts';

/** A node's or edge's look: a stage's outcome, a branch's state, or the saved report. */
type FlowTone = ScriptReviewStageRow['outcome'] | 'taken' | 'not_taken';

const TONE_ICONS = {
  succeeded: Check,
  failed: X,
  not_applicable: Minus,
  not_attempted: CircleDashed,
  taken: Shuffle,
  not_taken: Minus,
} as const satisfies Record<FlowTone, LucideIcon>;

const TONE_BADGES = {
  succeeded: 'success',
  failed: 'destructive',
  not_applicable: 'outline',
  not_attempted: 'warning',
  taken: 'warning',
  not_taken: 'outline',
} as const satisfies Record<FlowTone, 'success' | 'destructive' | 'outline' | 'warning'>;

function FlowNode({ tone, name, status, detail = null, label = null, icon, lane = false }: Readonly<{
  tone: FlowTone;
  name: string;
  status: string;
  detail?: string | null;
  /** The branch condition leading to this node. */
  label?: string | null;
  icon?: LucideIcon;
  /** In a half-width lane a success is left to its icon, keeping the node to one row. */
  lane?: boolean;
}>) {
  const Icon = icon ?? TONE_ICONS[tone];
  return (
    <div className="c-script-review-flow__node" data-tone={tone}>
      {label === null ? null : <span className="c-script-review-flow__condition">{label}</span>}
      <div className="c-script-review-flow__head">
        <span aria-hidden="true" className="c-script-review-flow__icon"><Icon /></span>
        <span className="c-script-review-flow__name">{name}</span>
        {lane && tone === 'succeeded' ? <span className="sr-only">{status}</span> : <Badge variant={TONE_BADGES[tone]}>{status}</Badge>}
      </div>
      {detail === null ? null : <p className="c-script-review-flow__detail"><RecordedText text={detail} /></p>}
    </div>
  );
}

/** Edges between one or two lanes, whose centers sit at a quarter and three quarters of the width. */
function FlowEdges({ kind, tones }: Readonly<
  | { kind: 'straight'; tones: readonly [FlowTone] }
  | { kind: 'fork' | 'join'; tones: readonly [FlowTone, FlowTone] }
>) {
  const paths = kind === 'straight'
    ? ['M 50 0 V 24']
    : kind === 'fork'
      ? ['M 50 0 V 9 H 25 V 24', 'M 50 0 V 9 H 75 V 24']
      : ['M 25 0 V 15 H 50 V 24', 'M 75 0 V 15 H 50 V 24'];
  const arrows = kind === 'fork' ? [[25, tones[0]], [75, tones[1]]] as const : [[50, tones[0]]] as const;
  return (
    <div aria-hidden="true" className="c-script-review-flow__edges">
      <svg preserveAspectRatio="none" viewBox="0 0 100 24">
        {/* The way taken draws last, so it stays on top where the edges share a stem. */}
        {paths
          .map((path, index) => ({ path, tone: tones[index] ?? tones[0] }))
          .sort((left, right) => Number(isTaken(left.tone)) - Number(isTaken(right.tone)))
          .map(({ path, tone }) => <path d={path} data-tone={tone} key={path} vectorEffect="non-scaling-stroke" />)}
      </svg>
      {arrows.map(([position, tone]) => (
        <span className="c-script-review-flow__arrow" data-tone={tone} key={position} style={{ insetInlineStart: `${position}%` }} />
      ))}
    </div>
  );
}

function isTaken(tone: FlowTone): boolean {
  return tone !== 'not_applicable' && tone !== 'not_attempted' && tone !== 'not_taken';
}

/**
 * The analysis as it is routed: the precheck, the original scan beside webcrack
 * and its derived scan, classification, then the bypass rule choosing the Agent
 * or its bypass, and the saved report. The branch not taken stays visible,
 * dashed, so a reviewer sees what was skipped as well as what ran.
 */
function ChecksFlow({ body }: Readonly<{ body: ScriptReviewReportBody }>) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  const row = (stage: ScriptReviewAnalysisStage): ScriptReviewStageRow => body.stages.find((item) => item.stage === stage)!;
  const stageNode = (stage: ScriptReviewAnalysisStage, { label = null, lane = false }: Readonly<{ label?: string | null; lane?: boolean }> = {}) => {
    const { outcome, detail } = row(stage);
    return <FlowNode detail={detail} label={label} lane={lane} name={t(`stage.${stage}`)} status={t(`outcome.${outcome}`)} tone={outcome} />;
  };
  const tone = (stage: ScriptReviewAnalysisStage): FlowTone => row(stage).outcome;
  const { routing } = body;
  const bypassed = body.agent.kind === 'bypassed';
  const routed = routing !== null;
  const agentTone: FlowTone = bypassed || !routed ? 'not_taken' : tone('agent_review');
  const bypassTone: FlowTone = bypassed ? 'taken' : 'not_taken';
  const decisionDetail = routing === null
    ? t('routing.none')
    : routing.kind === 'unclassified'
      ? t('flow.decisionNone')
      : t('flow.decisionScore', { score: formatScore(routing.bypassScore), threshold: formatScore(routing.threshold) });
  return (
    <ol className="c-script-review-flow">
      <li>{stageNode('precheck')}</li>
      <li aria-hidden="true" className="c-script-review-flow__link"><FlowEdges kind="fork" tones={[tone('original_scan'), tone('deobfuscation')]} /></li>
      <li>
        <ul className="c-script-review-flow__lanes">
          <li className="c-script-review-flow__lane">{stageNode('original_scan', { lane: true })}</li>
          <li className="c-script-review-flow__lane">
            {stageNode('deobfuscation', { lane: true })}
            <FlowEdges kind="straight" tones={[tone('derived_scan')]} />
            {stageNode('derived_scan', { lane: true })}
          </li>
        </ul>
      </li>
      <li aria-hidden="true" className="c-script-review-flow__link"><FlowEdges kind="join" tones={[tone('original_scan'), tone('derived_scan')]} /></li>
      <li>{stageNode('classification')}</li>
      <li aria-hidden="true" className="c-script-review-flow__link"><FlowEdges kind="straight" tones={[routed ? 'succeeded' : 'not_taken']} /></li>
      <li>
        <FlowNode
          detail={decisionDetail}
          icon={GitBranch}
          name={t('flow.decision')}
          status={routed ? t('flow.decided') : t('flow.notTaken')}
          tone={routed ? 'succeeded' : 'not_taken'}
        />
      </li>
      <li aria-hidden="true" className="c-script-review-flow__link"><FlowEdges kind="fork" tones={[agentTone, bypassTone]} /></li>
      <li>
        <ul className="c-script-review-flow__lanes">
          <li className="c-script-review-flow__lane">
            {stageNode('agent_review', {
              label: routing?.kind === 'score_within_threshold' || bypassed ? t('flow.withinThreshold') : t('flow.required'),
              lane: true,
            })}
          </li>
          <li className="c-script-review-flow__lane">
            <FlowNode
              label={t('flow.aboveThreshold')}
              name={t('flow.bypass')}
              status={bypassed ? t('flow.taken') : t('flow.notTaken')}
              tone={bypassTone}
            />
          </li>
        </ul>
      </li>
      <li aria-hidden="true" className="c-script-review-flow__link"><FlowEdges kind="join" tones={[agentTone, bypassTone]} /></li>
      <li>
        <FlowNode icon={FileCheck2} name={t('flow.report')} status={t('flow.saved')} tone="succeeded" />
      </li>
    </ol>
  );
}

/** A stage that does not apply never counts as finished or missing. */
export function ChecksCard({ body }: Readonly<{ body: ScriptReviewReportBody }>) {
  const t = useTranslations(scriptReviewMessages);
  const applicable = body.stages.filter(({ outcome }) => outcome !== 'not_applicable');
  const finished = applicable.filter(({ outcome }) => outcome === 'succeeded').length;
  return (
    <ReportCard
      description={t('checks.summary', { finished, total: applicable.length })}
      heading={t('checks.heading')}
    >
      <ChecksFlow body={body} />
    </ReportCard>
  );
}
