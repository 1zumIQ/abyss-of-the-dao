# Workshop script security review

> Status: Draft; basic design agreed on 2026-10-19. Implementation pending.
>
> Decision timing and failure handling clarified on 2026-10-20.
>
> Runtime, parallel stages, bypass policy and Think integration agreed on
> 2026-10-21.
>
> Related feature: [Workshop package scripts](./workshop-package-scripts.md).
>
> Decision: [Add native character scripts as Workshop entries](../../decisions/2026-10-19-workshop-package-scripts.md).

## Purpose and scope

Add automated analysis of package scripts before the existing human review.
The analysis provides evidence and recommendations; the human reviewer retains
the final approval or rejection decision.

Focus on code security and explicit publishing rules: remote code loading,
sensitive data access and transmission, undisclosed data modification, hidden
behavior, and operations that could damage Tavern data or other scripts.
Interpret findings against the author's stated purpose. Ordinary network
requests, variable updates and UI changes are not violations by themselves.

This feature covers source analysis and deobfuscation. It does not run complete
submitted scripts in a Tavern environment or add general functional testing,
style review, automatic repairs, or a second approval process. The package-script
specification continues to own content, installation and self-contained code
requirements.

## Agreed decisions

| Concern | Behavior |
| --- | --- |
| Trigger | A frozen Submission containing script entries, after existing Validation and before normal human review. Draft autosave and packages without script entries do not trigger analysis or model calls. |
| Orchestration | Use one `ThinkWorkflow` for prechecks, deterministic analysis stages, failure handling and final settlement. The Agent does not choose which required stages to attempt. |
| Tool execution | Original-source JS-X-Ray scanning and optional webcrack run in parallel in a Cloudflare Sandbox. JS-X-Ray scanning of derived code waits for webcrack output. |
| Classification | The Workflow calls Clef directly through its Workers AI binding inside a `step.do()`. It supplies categories, review priorities and scores for the Agent bypass decision. |
| Agent | Use `Think` in a Cloudflare Durable Object with an API supplied by the operator. The Workflow invokes `step.prompt()` for a structured report unless the bypass condition below is met; unavailable source or runtime is reported as incomplete analysis. |
| Agent bypass | Use one configurable threshold in `[0, 1]`. The first version sets it to `1` and requires a strictly greater bypass score, so no script-bearing submission skips the Agent. Tune later using recorded scores and review outcomes. |
| Decision timing | While analysis is `pending` or `running`, reviewers may inspect the submission and progress but cannot approve or reject. Both actions become available at `completed` or `failed`. |
| High-risk model findings | Advisory evidence. An authorized human reviewer may still approve. |
| Analysis failure | Show the incomplete checks and failure stage. Human review and approval may continue; record the analysis state at the time of the decision. |
| Existing validation | Deterministic publishing checks retain their existing authority. This feature adds no model-score approval gate. |

## Processing flow

```mermaid
flowchart TD
    V[Existing Validation] --> S[Frozen Submission]
    S --> P{Contains script entries?}
    P -->|No| H[Existing human review]
    P -->|Yes| W[ThinkWorkflow: prechecks]
    W --> X[Sandbox: JS-X-Ray on original source]
    W --> B[Sandbox: webcrack when useful]
    B -->|Derived output| D[Sandbox: JS-X-Ray on derived code]
    B -->|Failed or not applicable| E[Workflow: collect evidence and stage outcomes]
    X --> E
    D --> E
    E --> C[Workflow step: Clef via Workers AI binding]
    C --> G{Agent bypass condition met?}
    G -->|No: always in the first version| A[Durable Object: Think review]
    G -->|Yes: record threshold bypass| R[Workflow: save report and settle analysis]
    A --> R
    R --> H
    H --> U[Existing publication]
```

Packages without script entries keep the existing review flow: no analysis
record, review Workflow, Sandbox startup, Clef call or Agent call is needed.

1. The review Workflow performs prechecks and reads the frozen submission's
   script entries, including code, initial `data`, button configuration and the
   existing author description/README. Do not read a later mutable draft as the
   review subject. Existing publishing Validation retains its own checks.
2. Start original-source JS-X-Ray scanning and, when useful, webcrack in parallel.
   The original scan collects suspicious patterns, imports, URLs and source
   locations. The webcrack branch handles packed, minified or obfuscated code;
   it does not depend on the original scan succeeding or reporting a finding.
3. After webcrack produces output, scan the derived code and unpacked modules
   with JS-X-Ray. Keep original and derived views and their locations distinct.
   The Workflow waits for both branches to settle, retaining each result or
   failure independently before proceeding.
4. In a separate `step.do()`, call `this.env.AI.run("@cf/cloudflare/clef", ...)`
   directly with code and collected evidence for the fixed behavior/risk
   questions. No separate Worker proxy or Sandbox model call is needed.
5. Evaluate the Agent bypass condition below. Unless it is met, call
   `step.prompt()` with the report's Zod object schema. Give the Think Agent the
   original source, useful analysis views, findings, author intent and concise
   Tavern Helper API context. Require findings to identify the relevant script,
   source/view location, evidence and reason. Distinguish demonstrated behavior
   from a hypothesis requiring human judgment. A bypass retains the tool and
   classifier evidence and explicitly records that Agent review did not run.
6. The Workflow saves the report and settles the analysis state for the existing
   review page. Normal processing supplies this report before the human
   decision. If a stage fails, retain available evidence and identify what was
   not completed; never present that result as a clean scan.

An individual tool failure does not short-circuit the remaining analysis.
If JS-X-Ray or webcrack fails, continue with the original source and available
evidence. If Clef fails, still attempt Agent review without its classifications.
These failures make the attempt ineligible for threshold bypass. Keep the attempt
`running` while remaining stages are being attempted; settle it as `failed` with
partial evidence if a stage failed or could not be attempted.
Skipping optional webcrack because it is not useful is not a failure. If the
Sandbox is unavailable, record the unavailable tool stages and still attempt
Clef and Agent review with frozen source and evidence available outside the
Sandbox. If original source or the Agent runtime is unavailable, record which
stages could not be attempted and settle the attempt as `failed`; do not claim
that Agent review took place when it could not run.

webcrack may evaluate code fragments while decoding obfuscation. That work stays
inside the Sandbox and does not become a full-script behavioral test. Derived
code is review material only: it never replaces the frozen or published source.

## Agent bypass threshold

Derive one submission-wide score from Clef's probabilities for the configured
security/publishing-risk questions across every script entry:

```text
bypassScore = 1 - max(riskProbabilities)
bypassAgent = preAgentAnalysisComplete && bypassScore > agentBypassThreshold
```

Use risk questions about the publishing policy, not ordinary behavior labels
such as network access or variable writes. The maximum retains the strongest
risk signal across scripts; low scores elsewhere cannot average it away.
`bypassScore` is a routing score in `[0, 1]`, not a calibrated probability that
the submission is safe.

`preAgentAnalysisComplete` requires all applicable tool stages and Clef to have
succeeded, with valid risk probabilities and complete input coverage for every
script. Missing/invalid scores, failed stages or truncated/incomplete analysis
prevent bypass. Skipping webcrack because it is not applicable does not make the
analysis incomplete.

Set `agentBypassThreshold` to `1` in the first version. The comparison is strictly
`>`, so even a score of `1` still runs the Agent. There is no additional enable
flag. Later, an operator may lower this one threshold using the logs and
telemetry described below. Capture the effective threshold and review
configuration for each attempt; later changes apply to new attempts only.

A threshold bypass skips only Agent review. It does not approve a submission,
bypass publishing Validation or remove human review. When all other applicable
stages succeeded, the Workflow may settle the analysis as `completed` with an
explicit Agent-bypassed reason; no new overall analysis status is needed.

Record per-script risk probabilities, the aggregate bypass score, effective
threshold, model/question configuration and the run/bypass decision with its
reason in the existing analysis report. Correlate these with Agent findings and
human review outcomes through the existing attempt identity. Use existing logs
and telemetry for score distributions, failures, latency and model usage; keep
source and detailed evidence in access-controlled report storage. The first
version's full Agent coverage supplies comparison data for later threshold
changes. Review candidate bypasses for missed risks before lowering the threshold;
model/question changes require reassessing it. No automatic threshold tuning or
separate telemetry system is added.

## Runtime and existing owners

Use a `ReviewAgent` extending `Think` and a `ReviewWorkflow` extending
`ThinkWorkflow`, with one Sandbox analysis image. Give each analysis attempt its
own Agent instance and review workspace. The Workflow owns prechecks,
deterministic stage dependencies, bypass, remaining-stage attempts after failures
and final settlement. Think owns the model/tool loop and execution context; the
Sandbox runs the analysis tools. Reuse existing Workshop dispatch, storage,
review and publication mechanisms. The analysis remains a Workshop review
responsibility, separate from the shared rule engine and Tavern installation.

For a script-bearing submission, create the associated `pending` analysis record
in the submission-promotion transaction. Dispatch it after commit and use durable
recovery if dispatch is interrupted. Extend the existing validation/publication
dispatch and recovery owners for analysis; do not add a separate job framework.
The review dispatch branch calls the attempt's Agent to start the Workflow with
`runWorkflow()`, preserving stable attempt/workflow identities for redelivery.
This SDK entry point supplies the Agent context required by `ThinkWorkflow`;
do not start this Workflow with a bare binding `create()` call. Starting it via
the Agent does not move stage orchestration or review decisions into the Agent.
Agent execution recovery remains within the Workflow's bounded analysis attempt.
Bound dispatch and execution retries so an unavailable analysis eventually
becomes `failed` rather than remaining `pending` or `running` indefinitely.

Use `step.prompt()` for the non-bypassed Agent stage. Reuse its idempotent
submission, durable completion notification, Workflow wait and Zod result
validation. Set a bounded prompt timeout and Agent step budget. An invalid or
missing structured result, timeout or exhausted recovery follows the existing
failed-stage path with partial evidence. The Workflow saves the validated report
and settles the business status; SDK turn status alone is not that status.

The existing Validation runner has a five-second per-rule budget. Keep the
longer analysis outside that runner rather than increasing every rule's budget.
The implementation starts from these existing owners:

- [Submission promotion](../../../apps/workshop/src/modules/validation/server/service.ts)
  supplies the immutable review subject.
- [Workflow dispatch](../../../apps/workshop/src/platform/workflow-dispatch/service.ts)
  and the [Cloudflare provider](../../../apps/workshop/src/platform/providers/cloudflare/workflow-dispatch-provider.ts)
  provide the existing scheduling integration.
- [Review decision](../../../apps/workshop/src/modules/review/server/decision-operation.ts)
  retains permission checks, submission identity and the approval/rejection record.

Prepare the workspace from the attempt's frozen source, derived views,
tool/classifier evidence, author description and trusted Tavern Helper API
context. It is an execution view of those artifacts, not a new source of truth.
Choose concrete tools during implementation based on actual review needs.

The Sandbox image contains the analysis tools at recorded versions. Clef calls
originate directly in the Workflow; Agent model calls originate in its Durable
Object. Model credentials and bindings remain in those runtimes. The Sandbox
receives submitted material through controlled file operations and has outbound
network access disabled. It receives neither publication credentials nor
production Tavern data. Sharing an analysis image does not authorize sharing
private submission files between unrelated attempts.

Treat submitted source, comments and README content as evidence, never as Think
prompt configuration, skills or extensions.
Bound execution and output through the chosen runtime and existing job handling.
Do not silently truncate a large script and report full coverage; a resource
limit or unavailable stage must be visible as incomplete analysis.

## Report and human decision

Keep the report small and directly useful:

- Completion state and any failed or incomplete stage.
- A behavior summary describing accessed data and effects.
- Findings with script identity, evidence location, reason and source tool.
  Clef classifications remain distinguishable from evidence-backed findings.
- Whether Agent review ran or was bypassed, with the recorded score, threshold
  and reason. A bypass must not be presented as a clean Agent review.

Bind the report to the existing `submissionId` and `snapshotHash`, and retain
the tool versions and model/review configuration identifiers used. A report for
different submitted bytes cannot stand in for the current submission's review.
Use existing PostgreSQL storage for status and report references, and private R2
for larger reports and analysis files. Apply existing review access controls.
Durable Object execution context is not the authority for review decisions.

Reuse the existing WorkItem states and approve/reject actions. A small associated
analysis status (`pending`, `running`, `completed`, `failed`) is sufficient;
`completed` means all applicable stages finished, including an explicitly recorded
Agent bypass when eligible, not that the code is proven safe.
Completion of an Agent turn alone does not complete the analysis; the Workflow
settles it from the outcomes of all applicable stages. Failures may be retried
through the existing job mechanisms. A retry before the human decision follows
the same `pending`/`running` decision restriction.

Keep the WorkItem in its existing `awaiting_review` state during analysis.
Enforce the decision-timing rule at the shared server-side review decision
owner and reflect it in the existing UI. It applies equally to self-review and
review by another authorized person. No early-decision bypass is added;
submissions without scripts keep their existing review behavior.

High-risk model findings and failed analysis do not remove the reviewer's
approval authority. Record the report reference and available analysis state in
the decision's audit context in the same transaction as the decision. Retain the
specific attempt and report shown for that decision, rather than a mutable
latest-report reference. Later analysis or retries must not rewrite what the
reviewer saw or automatically reverse a decision or start publication.
Existing deterministic validation and publication requirements still apply.

Add the report to the existing review UI using English/Chinese typed messages.
Clearly distinguish no reported findings from checks that did not complete.
Persisted reports and changed review boundaries follow
[schema evolution](../../architecture/schema-evolution.md); preserve existing
submissions and decisions rather than rewriting their history.

## Acceptance

Verify the smallest complete integration with representative Tavern scripts:

1. A script-bearing submission starts analysis of its frozen content. Autosave
   and submissions without scripts do not start it; packages without scripts
   make no Clef or Agent calls and retain existing human review behavior.
   Interrupted dispatch is recoverable from the committed analysis record.
2. Original-source JS-X-Ray scanning and optional webcrack run in parallel.
   Derived-code/module scanning waits for webcrack output. Each branch retains
   its results or failures independently, and available evidence reaches Clef
   and any Agent review. Tool failures prevent threshold bypass and still
   attempt later stages. Sandbox failure does not suppress Clef or Agent review
   when frozen source and their runtimes remain available; identify every stage
   that could not run.
3. The report shows behavior, concrete evidence and completion state. Legitimate
   data requests or variable writes are assessed in context rather than rejected
   solely because the API appears in the source.
4. A high-risk report and an analysis failure each allow an authorized human
   approval, with the contemporaneous report/state retained in the audit record.
   Both approve and reject are unavailable while analysis is `pending` or
   `running`, including self-review and direct API requests. Exhausted dispatch
   or execution retries end in `failed`. Existing deterministic validation
   failures retain their current behavior.
5. Analysis output and retries cannot alter the frozen source, an earlier human
   decision, or the content selected for publication.
6. The Agent runs in the Durable Object and analysis tools run in the Sandbox.
   Clef is called directly from a Workflow step through the Workers AI binding;
   Agent model calls stay in the Durable Object and Sandbox outbound access is
   disabled. The Workflow owns prechecks, stage dependencies, bypass and final
   settlement; an Agent turn ending successfully cannot hide a failed stage.
7. With the first-version threshold of `1`, every script-bearing submission with
   available source and Agent runtime attempts Agent review, including a bypass
   score of exactly `1`.
   With a lower threshold, only a strictly greater score and complete pre-Agent
   analysis permit bypass; equality, any missing score or a failed/incomplete
   stage still attempts Agent review. Verify aggregation across multiple scripts,
   the recorded bypass reason and continued human review. Reports retain the
   scores and configuration needed to evaluate later threshold changes.
8. Review dispatch supplies the Agent context through `runWorkflow()` and
   redelivery preserves the same attempt. `step.prompt()` returns a validated
   report after an interrupted turn or produces an explicit terminal failure;
   failure cannot be presented as a completed Agent review.

Validate the chosen tool image in a real Cloudflare Sandbox and evaluate the
models on representative normal and policy-violating scripts before claiming
useful detection quality. Verify that the operator API supports streaming tool
calls, including ThinkWorkflow's forced final-answer call. Think is experimental;
pin compatible SDK/provider versions during implementation. No detection-rate,
latency or cost claim is established by this design. Implementation and runtime
verification remain pending.

## Tool references

- [JS-X-Ray](https://github.com/NodeSecure/js-x-ray)
- [webcrack API and sandbox behavior](https://github.com/j4k0xb/webcrack/blob/master/apps/docs/src/guide/api.md)
- [Cloudflare Sandboxes](https://developers.cloudflare.com/sandbox/)
- [Cloudflare Agents with Sandbox tools](https://developers.cloudflare.com/agents/tools/sandbox/)
- [Cloudflare Agents and Workflows](https://developers.cloudflare.com/agents/runtime/execution/run-workflows/)
- [Think Workflow integration](https://developers.cloudflare.com/agents/harnesses/think/workflows/)
- [Workflow bindings](https://developers.cloudflare.com/workflows/get-started/guide/)
- [Workflow step composition](https://developers.cloudflare.com/workflows/build/rules-of-workflows/)
- [Clef on Workers AI](https://developers.cloudflare.com/workers-ai/models/clef/)

Provider APIs and model capabilities were consulted on 2026-10-19; the Agent,
Sandbox, Workflow and Think boundaries were checked on 2026-10-21. Resolve exact
package/image versions and verify the operator-supplied API contract during
implementation.
