# Workshop script security review

> Status: Draft; basic design agreed on 2026-10-19. Attempt and report
> persistence, attempt admission and dispatch implemented on 2026-10-28, and the
> analysis Workflow core, settlement, Sandbox tool stages, classification,
> Agent review, report presentation, review integration, decision binding,
> observability, retention and environment rollout on 2026-10-29.
>
> Decision timing and failure handling clarified on 2026-10-20.
>
> Runtime, parallel stages, bypass policy and Think integration agreed on
> 2026-10-21.
>
> Related feature: [Workshop package scripts](./workshop-package-scripts.md).
>
> Decision: [Add native character scripts as Workshop entries](../../decisions/2026-10-19-workshop-package-scripts.md).
>
> Target ownership aligned on 2026-10-25 with the
> [capability-package specification](../../architecture/capability-package-boundaries.md).
>
> Agent tools, complete report presentation/delivery and storage/cleanup
> responsibilities clarified on 2026-10-26.
>
> Decoupled from package-script support on 2026-10-26: Submission admits no
> analysis attempt and human decisions do not wait for analysis.
>
> Attempt and report persistence implemented on 2026-10-28
> ([#342](https://github.com/1zumIQ/abyss-of-the-dao/issues/342)).
>
> Attempt admission and dispatch implemented on 2026-10-28
> ([#343](https://github.com/1zumIQ/abyss-of-the-dao/issues/343)).
>
> Analysis Workflow core and settlement implemented on 2026-10-29
> ([#344](https://github.com/1zumIQ/abyss-of-the-dao/issues/344)).
>
> Sandbox JS-X-Ray and webcrack stages implemented on 2026-10-29
> ([#345](https://github.com/1zumIQ/abyss-of-the-dao/issues/345)); their
> finding policy, failure semantics and the administrator retry/bypass seam
> were agreed the same day.
>
> Classification implemented on 2026-10-29
> ([#346](https://github.com/1zumIQ/abyss-of-the-dao/issues/346)). The same day
> the classifier changed from Clef to OpenAI Decisions (`gpt-6-luna`) through
> Cloudflare AI Gateway, and its question set, size bound and routing record
> were agreed.
>
> Agent review implemented on 2026-10-29
> ([#347](https://github.com/1zumIQ/abyss-of-the-dao/issues/347)). The same day
> the operator-edited provider settings, their secrets, the pinned Tavern Helper
> snapshot, location resolution and Agent release were agreed, and the Tavern
> Helper reference wording was corrected: the JS-Slash-Runner checkout is not
> committed.
>
> Report presentation implemented on 2026-10-29
> ([#348](https://github.com/1zumIQ/abyss-of-the-dao/issues/348)). The same day
> its states, prose rendering, hidden-character marking and the locale of
> recorded text were agreed, and its entry wording was corrected: a React view
> is a client entry over a browser-safe view model.
>
> Review integration and decision binding implemented on 2026-10-29
> ([#349](https://github.com/1zumIQ/abyss-of-the-dao/issues/349)). The same day
> the view token, the decision's analysis record and its storage in Script
> Review through a participant port Review defines, the analysis delivery and
> administrator retry and bypass were agreed, revising "Review records" the
> analysis in its audit context to Script Review recording it in Review's
> decision transaction.
>
> Observability, retention and environment rollout implemented on 2026-10-29
> ([#350](https://github.com/1zumIQ/abyss-of-the-dao/issues/350)). The same day
> the cleanup of report objects an unpublished package's deletion leaves, the
> `workshop-script-review` Flagship availability, the optional-artifact
> lifecycle rule, stage spans and the deployment order were agreed, revising the
> trigger: a committed script-bearing submission admits analysis only while its
> environment has Script Review available.
>
> Review SDK implemented on 2026-10-30
> ([decision](../../decisions/2026-10-30-script-review-sdk.md)): the Agent's
> instructions, documents and references moved to a private repository published
> to R2 by commit, and the Agent gained commands in its own sandbox with logged,
> allowlisted network access, revising the earlier read-only tool set.
>
> Classifier size budget simplified on 2026-11-01
> ([#419](https://github.com/1zumIQ/abyss-of-the-dao/issues/419)): the stage
> classifies each script in one request of at most 828,000 bytes; when one does
> not fit, classification is not applicable and the Agent classifies the lines
> it chooses, replacing classification of large scripts in parts.

Script Review is delivered separately from native package-script support, which
does not depend on it. `@daoyuan/script-review` holds the attempt and formal
report contracts, the `workshop_script_review_attempts` repositories, private
R2 report storage, attempt admission, recovery and the analysis Workflow core.
Workshop admits an attempt after each committed script-bearing submission and
starts it through the attempt's Agent. The core
runs and settles every started attempt. Its [Sandbox tool stages](#sandbox-tool-stages)
run JS-X-Ray and webcrack in a per-stage-run Cloudflare Sandbox container, and
its [classification stage](#classification-stage) asks `gpt-6-luna` the fixed
risk questions through each environment's AI Gateway, and its
[Agent review stage](#agent-review-stage) runs one Think review turn with the
provider and model operators configure. Until an environment has Agent settings,
credentials and a published review SDK commit, that stage fails retryably, so every
attempt there settles `failed` with a report of its tool findings,
classifications and incomplete checks.
The [report panel](#report-presentation) presents an attempt and its report on
the review page, each decision records the analysis view its reviewer saw, and
administrators retry or bypass failed analysis there
([review integration](#review-integration)).
Deleting a package before its first publish removes its attempt rows with the
Submission and hands their report objects to the
[report cleanup](#report-cleanup) lane. Each environment's
`workshop-script-review` Flagship key makes Script Review available there:
Preview turns it on, and Production keeps it off until the
[deployment order](#deployment-order-and-rollback) enables it. Preview has run
the analysis end to end: attempt `01a18d12-…` (2026-10-30) settled `completed`
with its stored report matching the recorded hash and size, and every
applicable stage succeeded. A rejection recorded that attempt and its report as
the view shown, and deleting another package settled its three report rows
`deleted` with an empty dead-letter queue. Production has no analysis runtime.

## Purpose and scope

Add automated analysis of package scripts as advisory evidence for the existing
human review. The analysis provides evidence and recommendations; the human
reviewer retains the final approval or rejection decision and does not wait for
analysis to make it.

Focus on code security and explicit publishing rules: remote code loading,
sensitive data access and transmission, undisclosed data modification, hidden
behavior, and operations that could damage Tavern data or other scripts.
Interpret findings against the author's stated purpose. Ordinary network
requests, variable updates and UI changes are not violations by themselves.

The priority is security admission to Workshop: prevent malicious or unauthorized
behavior from reaching users through published scripts. Concrete, consequential
script vulnerabilities are secondary; routine functionality, compatibility and
style review are outside this analysis. Author claims are evidence of intent,
not permission to cause harm or override publishing rules. The focused
[review policy](./workshop-package-scripts.md#security-review-policy) is also the
SDK's generated policy reference, excluding project implementation history.

This feature covers source analysis and deobfuscation. The Agent can run tools
and its own code in its sandbox, and is told not to run complete submitted
scripts, but nothing prevents it. Workshop does not run them in a Tavern
environment or add general functional testing,
style review, automatic repairs, or a second approval process. The package-script
specification continues to own content, installation and self-contained code
requirements.

During early rollout, the [Editor script entry flag](./workshop-package-scripts.md#editor-script-entry-availability)
allows script authoring in Preview while Production entrypoints remain closed.
This availability decision belongs only to Editor delivery; the analysis and
human-review flows defined here do not evaluate that flag.

## Package boundaries

`@daoyuan/script-review` owns an analysis attempt's identity/state, stage policy,
tool/model/Workflow execution core, source and evidence views, bypass decision,
structured report, attempt/report repositories, independent report
presentation, dispatch/recovery policy and analysis settlement. Its
subject is frozen submitted content. An analysis attempt is separate from a release Publication attempt and
has no human approval, source mutation, installation or publication authority.

Script Review depends on Domain's script and frozen-content models and on Rules
where analysis prechecks need deterministic content policy. Domain and Rules do
not depend on Script Review. Rules retains publishing validation authority;
Rule Engine does not run the long analysis or determine model-based approval.
Script Review does not depend on Publication, and Publication does not depend on
Script Review. Editor owns frozen Submission admission, whose commit currently
runs in Validation's submission promotion through Editor's Draft admission port,
without admitting analysis;
Script Review admits its own attempts for committed frozen submissions. Review
composes the human decision and approved Publication start. Explicit participant operations
share one Database transaction without cyclic imports. App configured
entrypoints bind these operations and do not retain an analysis orchestrator.

| Owner | Responsibility |
| --- | --- |
| Script Review | Complete analysis contracts, stage dependencies, evidence coverage, failure/bypass semantics, runtime, attempt/report persistence and retained report evidence, recovery, report presentation (a browser-safe view model and its client panel), the review page's analysis view, decision record and administrator retry/tests. |
| Domain / Rules | Content and protocol definitions / deterministic content and artifact judgments. |
| Editor | Frozen Submission admission only, committed today by Validation's submission promotion, which locks and freezes the Draft through Editor's Draft admission port; neither admits or dispatches analysis or depends on Script Review. |
| Review | Review queries/UI/repositories, access orchestration, decision audit and atomic decision/Publication creation, with a neutral decision participant port and analysis slot; analysis state never blocks a decision. |
| Workshop Governance / Database | Shared identity/access policy / one schema, append-only migrations and transaction mechanisms used by the capability repositories. |
| Workshop App | Page/route adapters, configured Workflow/Agent/Sandbox entrypoints, provider credentials/binding and deployment; no business repository or orchestrator. |
| Publication | Complete release lifecycle, execution, repositories and status presentation for approved frozen content; no analysis lifecycle or human decision. |
| Tavern Runtime / native Helper | Managed installation and persistence / native script execution, independent of analysis runtimes. |

## Agreed decisions

| Concern | Behavior |
| --- | --- |
| Trigger | A committed frozen Submission containing script entries, alongside normal human review, while the environment's `workshop-script-review` Flagship key is on (revised on 2026-10-29). Draft autosave and packages without script entries do not trigger analysis or model calls. |
| Orchestration | Script Review owns one `ThinkWorkflow` analysis core for prechecks, deterministic stage dependencies, failure handling and final settlement. The App supplies configured runtime/provider bindings; Script Review owns storage operations and repositories. The Agent does not choose which required stages to attempt. |
| Tool execution | Original-source JS-X-Ray scanning and optional webcrack run in parallel in a Cloudflare Sandbox. JS-X-Ray scanning of derived code waits for webcrack output. |
| Classification | The Workflow calls OpenAI Decisions (`gpt-6-luna`) through Cloudflare AI Gateway with its Workers AI binding inside a `step.do()` (revised from Clef on 2026-10-29). Its fixed risk questions are the categories, their probabilities the scores, and their order by probability the review priority for the Agent bypass decision. |
| Agent | Use `Think` in a Cloudflare Durable Object with an API supplied by the operator. It inspects prepared materials using file/search tools and runs commands in the attempt's sandbox, following the published review SDK's instructions; the Workflow invokes `step.prompt()` for structured review content unless bypassed. Unavailable source or runtime is reported as incomplete analysis. |
| Agent bypass | One configurable threshold in `[0, 1]`, initially `1`, requires a strictly greater bypass score, so no script-bearing submission skips the Agent. Subsequent threshold changes require recorded scores and review outcomes. |
| Decision timing | Analysis is advisory. Reviewers may approve or reject in any analysis state, including none; the decision records the analysis state it showed. |
| High-risk model findings | Advisory evidence. An authorized human reviewer may still approve. |
| Analysis failure | Show the incomplete checks and failure stage. Human review and approval may continue; record the analysis state at the time of the decision. |
| Existing validation | Deterministic publishing checks retain their existing authority. This feature adds no model-score approval gate. |

## Analysis stage contracts

Arrows describe required analysis-stage dependencies and the human decision
boundary, not package imports or implementation tasks.

```mermaid
flowchart TD
    V[Existing Validation] --> S[Frozen Submission]
    S --> H[Existing human review]
    S --> P{Contains script entries?}
    P -->|No| Z[No analysis]
    P -->|Yes| W[ThinkWorkflow: prechecks]
    W --> X[Sandbox: JS-X-Ray on original source]
    W --> B[Sandbox: webcrack when useful]
    B -->|Derived output| D[Sandbox: JS-X-Ray on derived code]
    B -->|Failed or not applicable| E[Workflow: collect evidence and stage outcomes]
    X --> E
    D --> E
    E --> C[Workflow step: gpt-6-luna Decisions via AI Gateway]
    C --> G{Agent bypass condition met?}
    G -->|No: always in the first version| A[Durable Object: Think review]
    G -->|Yes: record threshold bypass| R[Workflow: save report and settle analysis]
    A --> R
    R -.->|Advisory evidence| H
    H -->|Approved| U[Publication of approved frozen content]
    H -->|Rejected| N[No publication]
```

Packages without script entries keep the existing review flow: no analysis
record, review Workflow, Sandbox startup, classifier call or Agent call is needed.

The analysis subject includes frozen script code, initial `data`, buttons and
the existing author description/README. A later mutable Draft is not the review
subject, and analysis does not replace existing publishing Validation.

| Stage | Contract |
| --- | --- |
| Original-source scan | JS-X-Ray collects suspicious patterns, imports, URLs and source locations from original submitted code. |
| Optional deobfuscation | webcrack handles packed, minified or obfuscated code in parallel with the original scan, independently of that scan's success or findings. |
| Derived-source scan | JS-X-Ray examines available webcrack output and unpacked modules after that output exists. Original and derived views retain distinct locations. Both branches settle independently before classification. |
| Classification | The Workflow calls `openai/decisions` (`gpt-6-luna`) through its Workers AI binding and the environment's AI Gateway in one `step.do()` per script, using each script's code and tool findings for the fixed risk questions. There is no Worker proxy or Sandbox model call. When a script's request exceeds the budget, nothing is truncated or sent: classification is not applicable and the Agent classifies the lines it chooses ([size bound](#classification-stage)). |
| Agent report | Unless the recorded bypass condition holds, `step.prompt()` uses a Zod object schema for the overall review and inline comments with risk levels and source locations. Context includes original source, useful derived views, findings, author intent and trusted Tavern Helper API context. The Workflow extracts actual snippets from the referenced views and adds stage outcomes and provenance to the formal report. |
| Settlement | The analysis Workflow saves the report through Script Review repositories and settles the attempt from all applicable stage outcomes. A bypass records that Agent review did not run. Failed/incomplete checks remain visible and are never presented as a clean scan. |

An individual tool failure does not short-circuit the remaining analysis.
If JS-X-Ray or webcrack fails, continue with the original source and available
evidence. If classification fails, is not attempted or is not applicable, still
attempt Agent review without its classifications.
These outcomes make the attempt ineligible for threshold bypass. Keep the attempt
`running` while remaining stages are being attempted; settle it as `failed` with
partial evidence if a stage failed or could not be attempted.
Skipping optional webcrack because it is not useful is not a failure, and neither
is classification left to the Agent for a script beyond the budget. If the
Sandbox is unavailable, record the unavailable tool stages and still attempt
classification and Agent review with frozen source and evidence available outside the
Sandbox. If original source or the Agent runtime is unavailable, record which
stages could not be attempted and settle the attempt as `failed`; do not claim
that Agent review took place when it could not run.

webcrack may evaluate code fragments while decoding obfuscation. That work stays
inside the Sandbox and does not become a full-script behavioral test. Derived
code is review material only: it never replaces the frozen or published source.

## Agent bypass threshold

Derive one submission-wide score from the classifier's probabilities for the configured
security/publishing-risk questions across every script entry:

```text
bypassScore = 1 - max(riskProbabilities)
bypassAgent = preAgentAnalysisComplete && classification !== null && bypassScore > agentBypassThreshold
```

Only a submission whose every script fit one classifier request has scores. When
one does not ([size bound](#classification-stage)), classification is not
applicable and records none, so the Agent always runs and classifies the lines it
chooses itself.

Use risk questions about the publishing policy, not ordinary behavior labels
such as network access or variable writes. The maximum retains the strongest
risk signal across scripts; low scores elsewhere cannot average it away.
`bypassScore` is a routing score in `[0, 1]`, not a calibrated probability that
the submission is safe.

`preAgentAnalysisComplete` requires all applicable tool stages and classification to have
succeeded, with valid risk probabilities and complete input coverage for every
script. Missing/invalid scores, failed stages or truncated/incomplete analysis
prevent bypass. Skipping webcrack, or classification left to the Agent, because it
is not applicable does not make the analysis incomplete.

The first-version `agentBypassThreshold` is `1`. The comparison is strictly
`>`, so even a score of `1` still runs the Agent. There is no additional enable
flag. The effective threshold and review configuration are fixed for each attempt;
operator configuration changes apply only to new attempts. The threshold is
Script Review's `SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD`, which admission records
on each attempt, so changing it is a reviewed code change with the recorded
evidence and decision record the rollout requires.

A threshold bypass skips only Agent review. It does not approve a submission,
bypass publishing Validation or remove human review. When all other applicable
stages succeeded, the Workflow may settle the analysis as `completed` with an
explicit Agent-bypassed reason; no new overall analysis status is needed.

Reports retain per-script risk probabilities, aggregate bypass score, effective
threshold, model/question configuration and the run/bypass decision with its
reason, correlated with Agent findings and human outcomes by attempt identity.
A bypass stores its reason. Why the Agent ran follows from those recorded facts
alone, so report v1 carries no second copy: the browser-safe
`scriptReviewAgentRouting` reads no classification, an incomplete earlier stage
or a score not above the threshold, in that order.
Lower thresholds require recorded evidence about these outcomes and missed risks;
a model/question change requires reassessment. The first version's full Agent
coverage provides the comparison baseline. Use Cloudflare-native observability
for routine diagnostics, failures, latency and model/tool-call traces, with
platform-managed retention. Formal review evidence follows the report retention
policy below; additional evaluation artifacts are retained only when needed.
There is no automatic threshold tuning or separate telemetry system.

## Runtime and application boundaries

The selected runtime contract uses a `ReviewAgent` extending `Think` and a
`ReviewWorkflow` extending `ThinkWorkflow`, with one Sandbox analysis image.
Each analysis attempt has its own Agent instance and review workspace. Script
Review owns the runtime core. Its analysis Workflow owns prechecks,
deterministic stage dependencies, bypass, remaining-stage attempts after failures
and final settlement. Think owns the model/tool loop and execution context; the
Sandbox runs the analysis tools. Script Review owns attempt recovery and PostgreSQL/private-R2 repositories,
receiving configured clients and credentials through App bindings.

For a committed script-bearing submission, Script Review admits its `pending`
analysis record in its own transaction, outside Submission admission, and
requests startup only after that commit; Script Review recovery retains the
committed identity when startup is interrupted.

The Validation request service that commits a frozen Submission hands each
committed or replayed `submitted` outcome to an App-configured after-submit
callback, which Workshop binds to Script Review admission after the response.
Editor and Validation do not import Script Review; their boundary registries
forbid it. The callback admits nothing while the environment's
`workshop-script-review` Flagship key is off, missing or unevaluable. Admission
verifies the frozen content against its recorded hash and admits nothing for
content without script entries, so scriptless submissions and Draft autosave
create no attempt and make no model call. The first-version
review configuration is `script-review-v1` with an `agentBypassThreshold` of
`1`. Admission is idempotent per submission: a replay returns the existing
initial attempt and tries startup only while it is still `pending`.

Workshop checks that the attempt is still the submission's unique active
`pending` attempt before calling the shared Workflow start helper. The helper
addresses the existing Agent by attempt ID. The Agent starts the instance
`script-review-<attemptId>` using `runWorkflow()`, which supplies the Agent
context `ThinkWorkflow` requires. Cloudflare's instance status resolves a
duplicate or a lost response. Startup does not update PostgreSQL; the first
analysis step marks the attempt `running`.

- A request lost after the Submission commit and before admission leaves the
  submission without analysis until a submit replay admits it. A submission
  committed while Script Review was unavailable also needs a submit replay
  after it is enabled.
- If startup fails after admission, the attempt remains `pending`. The
  `*/10` recovery Cron checks a random batch of 32 pending or running attempts.
  If a pending attempt's instance is missing or its status is unknown, the
  Cron rechecks that the attempt is still pending and requests the same ID.
  An active instance keeps its current state.
- If an instance is errored, terminated or complete and its attempt is still
  unsettled, recovery fails the attempt retryably as
  `SCRIPT_REVIEW_EXECUTION_ABANDONED` and releases its Agent. An administrator
  can admit a new attempt. A report the old run saved but could not settle
  stays unreferenced in private storage.
- Once its attempt is settled, the Agent destroys its storage: review
  materials, references, conversation and settings. A failed release is
  reported and leaves that state in place; an Agents SDK completion callback
  after the release may recreate an empty object holding only its Workflow
  tracking record.

The analysis core (`@daoyuan/script-review/workflow/analysis`) receives the
Workflow step, attempt repositories, private report store and stage
implementations (`/workflow/stages`) from the App, and in order it:

1. Starts the attempt for its stable Workflow ID. Only that ID can start or
   settle the attempt, and a start cannot reopen settled history.
2. Prechecks the attempt's review configuration and the verified frozen script
   entries; after a failed precheck it attempts no later stage. Otherwise it
   snapshots the Agent's settings for the whole attempt.
3. Runs the original-source scan in parallel with webcrack, and the
   derived-source scan only on webcrack's output.
4. Runs classification once both branches settled. The classifier's probabilities count
   only when they cover every analysed script exactly once; the core derives the
   bypass score from them.
5. Applies the bypass rule, otherwise runs the Agent stage within the Workflow,
   where it can wait on `step.prompt()`.
6. Assembles and saves the formal report, then settles the attempt.

Each stage runs in a bounded step. A stage that still throws after its retries,
or returns output that is invalid or cites scripts, sources or views the stage
did not examine, is recorded as failed, and the remaining stages still run. A
failed attempt records the earliest failed stage in dependency order, or the
report when it could not be assembled or saved, and is retryable only when every
recorded failure is. A stage without a configured runtime fails with
`SCRIPT_REVIEW_STAGE_UNCONFIGURED`.

### Model call retries

Both model calls, the classifier and the Agent, retry in these layers, each for
a failure the layer below cannot recover, and each failure in one layer only.
Every retry that reaches a model may be billed.

| Layer | Covers | Classifier | Agent | Schedule |
| --- | --- | --- | --- | --- |
| Request | One request failing before any reply | AI Gateway `retries` on the binding call | AI SDK `maxRetries` on the turn | 3 attempts, about 1 and 2 seconds apart |
| Reply lost mid-stream | A connection lost after a reply began | None: a classifier request is not streamed, so it fails as a request | The Agent continues its turn from its saved work, without running finished tools again (`classifyChatError` and `chatRecovery`) | 3 continuations, about 1, 2 and 4 seconds apart |
| Model call | Requests still failing, or continuations used up | None: a request still failing after the gateway's retries fails the stage | One restart from a cleared conversation, at once, only for a turn Think gave up on once its continuations ran out. A request still failing after the AI SDK's retries fails the stage | Agent: 1 restart |
| Attempt | Everything above exhausted | An administrator's retry of the failed attempt | The same | Manual, a new attempt |

Every model step of an Agent turn, continuations of a lost reply and the
restarted turn included, counts toward the review conversation's cumulative
step and token budget ([Agent review stage](#agent-review-stage)); the AI
SDK's retries of a request that got no reply belong to that request's step.
The classifier's requests keep their own budgets.

An answer the model gave is not a failed call: a refusal or an unexpected model
fails the classification stage without a retry, an Agent turn that timed out is
not run again, and an unusable Agent answer goes through the
[answer gate](#agent-answer-gate). The classification stage keeps only the
request layer for its requests: the Workers classifier throws an error that
remains after the gateway's retries as a `NonRetryableError`, so that script's
step fails without retrying it. A `classify risk plan` step reads the frozen
source and checks every request against the size budget, then each script's
request runs in its own `classify risk <index>` step. Those steps' own retries,
on the policy every stage uses, cover only what the gateway cannot retry: a
malformed answer, which throws when it is decoded, and a failed read of the
frozen source. A retry or replay asks the classifier again only for the script
whose step did not finish; answered scripts return their recorded results. A
classifier call the Agent makes keeps only the request layer too: a
refusal, unexpected model or unavailable classifier returns to the Agent as a
problem, and an error that remains fails that tool call, which the Agent sees.

A restart never sends a request the AI SDK already retried again; that error
fails the stage. The restart is for a turn Think gave up on: it starts the turn
in a new conversation, without the partial work Think could not continue, and
the new turn has its own continuations. The Agent configures Think's terminal
message for such a turn (`AGENT_TURN_UNRECOVERED_MESSAGE`), and the prompt error
carrying exactly that message tells the Workflow so.

A continuation is recognized from the error's messages, since a relay passes the
failure on as text, so an unrecognized wording fails the stage. It keeps the
turn's tool results and sends its earlier reasoning no further, and a provider
that rejects that history fails the stage too. The attempt limit also covers
Think's recovery from a stalled stream.

### Agent stream batching

Think stores each stream part durably and forwards it through the AI SDK's
stream layers, and that work per token is most of a review turn's CPU. Think
0.22 ran a submitted turn inside the alarm invocation that started it, so a
long turn's CPU and time counted against one invocation: Production reviews
passed the Worker's `limits.cpu_ms` (60 seconds) or the 15-minute alarm limit
and reset the object ([#691](https://github.com/1zumIQ/abyss-of-the-dao/issues/691)).
Workshop's [Think patch](../../../patches/README.md#think-submission-turns) now
returns from that invocation once the turn starts, as Think's own recovery
continuations do; the turn continues across the Agent's 30-second keepAlive
alarms, each a short invocation of its own. The Agent's model also joins
consecutive deltas of one content block, up to 4,096 characters, right after the
provider. Nothing reads a review's tokens as they arrive. Deltas whose provider
metadata differs stay apart, because that metadata can carry a reasoning
signature. Parsing and validating each provider event still happens per token.
On Preview, a review's Agent alarm used 62.5 seconds of CPU before batching and
reset the object; the first review after it (`01a18d12-…`, a different
submission) used 26 seconds. Production reviews at `xhigh` still used 38 to 62
seconds in one alarm, 4 to 13 percent of the time it ran. Turns Think recovered
after such a reset already ran across keepAlive alarms, and none used more than
15 seconds of CPU in one.

### Agent answer gate

An Agent's answer passes the same checks on both sides of the turn, so it can be
corrected instead of costing a whole review:

| Layer | Who runs it | What happens |
| --- | --- | --- |
| Self-check | The Agent, through its `check_review_answer` tool | For drafts with inline findings, the tool runs the answer schema and resolves every citation, reports problems and shows cited code. It does not judge security conclusions. A comment-free answer need not duplicate its prose in a self-check call. |
| Harness gate | The Workflow, after each turn | The answer schema and every citation are checked against the frozen source and views; the Agent's self-check is never trusted in their place |
| Message return | `runAgentConversation`, which knows nothing of reviews | Rejected answers, schema failures and a turn without an answer return as a message starting a new round in the same conversation, at most twice and only while the conversation's cumulative step and token budget lasts |

When the returns are used up, the failure stands: a citation that still does not
resolve fails as `SCRIPT_REVIEW_AGENT_LOCATION_INVALID`, and an unusable answer as
the stage's error. A problem the Agent cannot correct, such as a lost derived
view or unverifiable source, fails at once. A conversation that restarts a turn
Think gave up on begins again from the first message, and returns already used
still count. Other gates can reuse the conversation and its message return.

The non-bypassed Agent stage uses `step.prompt()` with its idempotent submission,
durable completion notification, Workflow wait and Zod result validation. Prompt
timeouts and Agent step budgets are bounded. An invalid or missing structured
result, timeout or exhausted recovery follows the existing
failed-stage path with partial evidence. The Workflow assembles and saves the
formal report and settles the business status; SDK turn status alone is not that
status.

The existing Validation runner retains its five-second per-rule budget; the
longer analysis has a separate lifetime and budget. The review workspace is an
execution view of the attempt's frozen source, derived views, tool/classifier
evidence, author description and trusted Tavern Helper/project references. It is
not a second source of truth.

### Sandbox tool stages

The tool stages (`@daoyuan/script-review/workflow/tool-stages`) receive two App
ports: a Sandbox per stage run and the attempt's derived-view store. Script
Review owns the stages, the runner (`src/sandbox/runner.ts`), the finding policy
and the shared fixture corpus; Workshop owns the Sandbox Durable Object, the
image build and its deployment.

| Concern | Behavior |
| --- | --- |
| Runtime | `WorkshopScriptReviewSandbox`, a SQLite Durable Object with a `durable_object`-scheduled Container in each environment (Wrangler never inherits containers), addressed as `<attemptId>/<stage>`. It starts the image on its first job as a `standard-1` instance with internet access disabled, runs one runner process per job with the job on standard input and the result on standard output, and keeps no files between jobs. Under this scheduling policy a process keeps root's capabilities whatever its user, so isolation rests on the container itself and its disabled internet access. The stage destroys the container once its results are captured, or after it failed; a 5-minute inactivity timeout stops one whose release never ran, and a failed release is reported rather than failing the stage. |
| Image | Build tooling stages a narrow context from the tested runner and `apps/workshop/containers/script-review` inputs: the digest-pinned Node base and the analysis tools' own package manifest and lockfile. Workshop checks the pinned tool versions and the source identity. |
| Versions | Reports record `SCRIPT_REVIEW_TOOLS` (`js-x-ray` 16.2.0, `webcrack` 2.16.0). Every runner result names the version it loaded; any other version fails the stage as `SCRIPT_REVIEW_TOOL_VERSION_MISMATCH` (retryable), never as findings from an unrecorded tool. |
| Source | Each stage reads the verified frozen source itself and covers exactly the scripts the precheck verified. It scans the module text Tavern Helper runs, which Rules' `tavernHelperScriptModule` takes from a whole-content Markdown fence. Locations refer to the authored content as the publishing syntax rule reports them: `\n`-counted 1-based lines, 1-based UTF-16 columns and an exclusive end. |
| Findings | Every default JS-X-Ray warning at aggressive sensitivity, with Critical, Warning and Information as `high`, `medium` and `low`, plus a `low` comment for each collected URL, IP address or module literal. A literal is reported once: through a warning at the same span where one exists, and an IP inside a reported URL folds into it. One comment per kind and value per view, and one for all encoded literals of a view, shows the first occurrence with the count. Snippets are the located text, shortened to 1 KiB with a marker; findings about a whole view anchor at its first code line. Comments are `demonstrated` evidence from `js-x-ray`. A stage whose comments alone exceed the report's 200 fails as `SCRIPT_REVIEW_<STAGE>_TOO_MANY_FINDINGS`. |
| Deobfuscation | webcrack runs on each module text, decoding string arrays with `isolated-vm` inside the container. It is not applicable when its output has the same syntax tree as the original (acorn 8.17.0, ignoring positions and raw spellings) and unpacked nothing; skipping it then is not a failure. Otherwise its output is view `webcrack` and each unpacked module (at most 63) is `webcrack.module-<n>`. Derived code goes only to the attempt Agent's review workspace at `/workspace/review/derived/<entryId>/<derivedViewId>.js`; step output carries view IDs. Each run first clears earlier views and clears them again when it fails or throws, so no partial views remain; later stages read only the views a successful outcome lists. More than 8 Mi UTF-16 units of output for one script fails as `SCRIPT_REVIEW_WEBCRACK_OUTPUT_TOO_LARGE`. No deobfuscated artifact is written to R2. |
| Derived scan | Rescans each original as its baseline and reports only kinds and values that neither the original view nor an earlier derived view of the same script showed. |
| Failure | Any script's tool failure fails the stage as incomplete analysis and names the script. Final and not retryable: `SOURCE_UNAVAILABLE`, `JS_X_RAY_PARSE_FAILED`, `JS_X_RAY_FAILED`, `JS_X_RAY_TIMEOUT`, `WEBCRACK_FAILED`, `WEBCRACK_TIMEOUT`, `WEBCRACK_OUTPUT_TOO_LARGE`, `WEBCRACK_TOO_MANY_VIEWS`, `SANDBOX_STAGE_TIMEOUT`. Final and retryable: `SANDBOX_UNAVAILABLE`, `TOOL_VERSION_MISMATCH`, `DERIVED_VIEW_MISSING`. Database, container start, transport and runner-protocol errors throw, so the core's bounded step retries apply. The job and result are Envelopes of a current-only protocol ([Script Review lineages](../../../packages/script-review/README.md#wire-lineages)): a runner answers a job of another version with `job_rejected`, and the stage throws on that answer or on any result of another version, as when a retried step reaches a container an earlier Worker version started. All codes carry the `SCRIPT_REVIEW_` prefix. |
| Budgets | Each JS-X-Ray job has 2 minutes and each webcrack job 5; a stage run has 12, inside the core's 15-minute step timeout. A job's deadline starts once its runner process starts, so a container start does not count against it, and a job past its deadline is killed. |
| Local development | `dev.enable_containers` is off, so `pnpm dev` needs no Docker and the tool stages fail as `SCRIPT_REVIEW_SANDBOX_UNAVAILABLE`. `DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS=true`, with Docker running, builds the image and runs the tools locally. |
| Deployed image | Preview and Production reference one published image by digest (`containers/script-review/published.json`, the `image` form of `containers[].images` in `wrangler.jsonc`), so a deployment never builds and the machine that deploys needs no Docker. After changing the Dockerfile, the runner or the image's lockfile, `pnpm --filter @daoyuan/workshop sandbox-image:publish` (local Docker, `CLOUDFLARE_ACCOUNT_ID`, a token that can write Containers) builds and pushes it to the account's managed registry and rewrites the pin; a Workshop test fails while the pin does not match the sources. |
| Fixtures | `@daoyuan/script-review/testing/script-fixtures` holds clean, obfuscated-benign, remote-code-loading, data-exfiltration and prompt-injection scripts with the tool findings each produces and the intent later stages must recognise. Tests run the real runner over them in `pnpm check`. |

JS-X-Ray recognizes neither browser storage or cookie exfiltration nor script
element injection; its collected addresses are the only tool evidence for them,
and classification and the Agent review must interpret it. Comments in source
are not code, so the tools neither follow nor report instructions written there.

Administrators retry or bypass a failed analysis from the review page
([review integration](#review-integration)). A retry admits a new attempt with
reason `retry` once every earlier attempt failed. A bypass is a retry whose
attempt names tool stages to skip: the core reads them from the attempt and
records each as `not_attempted` "Bypassed by an administrator" with the
retryable failure `SCRIPT_REVIEW_STAGE_BYPASSED`, so the attempt settles
`failed`, the Agent still reviews the remaining evidence and a threshold bypass
stays impossible. Bypassing deobfuscation leaves the derived scan not
applicable.

### Classification stage

The classification stage (`@daoyuan/script-review/workflow/classification-stage`)
receives one App port, the environment's Decisions classifier. Script Review owns
the question set, the shared evidence projection, classifier call policy and request and answer contract
(`@daoyuan/script-review/workflow/classifier`) and the routing record; Workshop
owns the AI binding, the gateway choice and its deployment.

| Concern | Behavior |
| --- | --- |
| Runtime | The Workflow and Agent's Workers AI binding runs `openai/decisions`, OpenAI Decisions on `gpt-6-luna`, through the gateway selected by the Worker's `SCRIPT_REVIEW_AI_GATEWAY_ID` variable. Both use the same classifier call policy and decoder. The request sets `cf-aig-no-wholesale: true` and requires an applicable OpenAI credential at the gateway. Wrangler never inherits the AI binding, so Preview and Production each declare it and the deployment artifact checks require it. Each request carries only the attempt ID, entry ID and question set as gateway metadata, and skips the gateway cache. |
| Questions | Question set `script-review-risk-v2`: one predicate each for `remote_code`, `data_exfiltration`, `data_tampering`, `hidden_behavior`, `interference` and `reviewer_manipulation`. These triage malicious/unauthorized behavior and publishing violations, not routine functional defects. Mere data requests, scoped updates, encoding, minification, ordinary conditions and benign reviewer-facing explanations do not establish those risks. Claims do not authorize harm. Changing questions needs a new set ID and reassessment; the bypass threshold remains `1`. |
| Input | One request per script, within the [size bound](#classification-stage), from the verified frozen review subject: a fixed evidence frame, the Tavern Helper module, that script's full authored fields (including initial data and buttons), package summary/README, tool-stage outcomes and its findings (title, view, location and explanation). Derived findings also carry their excerpts because their source is not otherwise included; original snippets and heuristic severity labels are omitted to avoid duplication and verdict anchoring. Full derived views, sibling source and host implementations are outside classifier coverage and remain the Agent's investigation. AI Gateway accepts only user messages of text or image parts. The size check includes all metadata; nothing is silently truncated. |
| Size bound | `gpt-6-luna` reads at most 922,000 input tokens, and byte-level tokens never outnumber UTF-8 bytes. A request whose serialized UTF-8 size is within the 828,000-byte budget, about nine tenths of that window, always fits and is never truncated; a source longer than the budget in UTF-16 code units is too large without being serialized. Authoring allows a script up to `WORKSHOP_CONTENT_LIMITS.text` code units ([content capacities](./workshop-content-capacities.md)), so its whole request, or its other evidence alone, can exceed the budget. Classification then covers no script: nothing is sent, split or truncated, the stage is `not_applicable` with a detail naming the script and records no scores, and the Agent must run. That is not incomplete analysis, so a successful Agent review settles the attempt `completed`. The Agent receives each script's classifier input and [`classify_risk`](#agent-tools-and-report-delivery), and chooses which lines to classify. A test leaves a script at authoring capacity, serialized entirely as escapes, to the Agent without a request. |
| Answers | The answer is third-party JSON decoded with its owning Zod schema. It must come from `gpt-6-luna` and answer each question once with a probability in `[0, 1]`. Another model fails as `SCRIPT_REVIEW_CLASSIFIER_MODEL_MISMATCH` (retryable); a refusal of any question fails as `SCRIPT_REVIEW_CLASSIFICATION_REFUSED` (not retryable) naming the script, and is never read as zero risk. A malformed or incomplete answer throws, so the core's bounded step retries apply before `SCRIPT_REVIEW_CLASSIFICATION_FAILED`; a gateway or transport error the gateway's retries did not recover fails the stage as `SCRIPT_REVIEW_CLASSIFICATION_FAILED` without a step retry ([model call retries](#model-call-retries)). |
| Budgets | At most four requests in flight, each with a one-minute gateway timeout per attempt; the stage has 12 minutes inside the core's 15-minute step timeout, shared with the tool stages' budget. The `classify risk plan` step records the stage's deadline, so every script step, retry and replay shares it. A request starts only while its full retry budget remains (three one-minute attempts plus exponential retry delays), and the deadline aborts a request still running, the gateway's final attempt included, since that attempt ignores the gateway timeout. A submission that outlasts it settles as `SCRIPT_REVIEW_CLASSIFICATION_TIMEOUT` (retryable) instead of a gateway error. No request starts after the first failure, and the stage reports the first failure in script order. |
| Recording | Reports record `gpt-6-luna` as the classification model and the per-script probabilities under the question set's ID, apart from findings. The core derives the bypass score and applies the threshold as described in [the bypass threshold](#agent-bypass-threshold). Classification left to the Agent records only its detail; the Agent's own classifier answers stay in its turn and its review, never report scores. |
| Local development | There is no AI binding unless `DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI=true`, so classification fails as `SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE` (retryable) and the Agent still runs. Opting in classifies through the local gateway, a remote call billed to the account. |
| Evidence | On 2026-10-29 the shared fixtures went through AI Gateway's REST `/ai/run` with the historical **v1** questions. The strongest risk was 0.05 for the clean script, and 1 for `hidden_behavior` (obfuscated-benign), `remote_code` (remote code loading), `data_exfiltration` (data exfiltration) and both `reviewer_manipulation` and `data_exfiltration` (prompt injection); calls took 0.7–4.5 s for about 1.3–2.5 thousand input tokens. Those measurements do not validate v2. Local tests establish exact metadata/excerpt transport, coverage and routing; model accuracy and end-to-end token/latency changes need an authorized paired evaluation. |

### Agent review stage

The Agent review stage (`@daoyuan/script-review/workflow/agent-stage`) receives
one App port, the Agent runtime: the operator-edited settings object, this
Worker's provider credentials, the private review SDK publications and the
attempt's Agent. Script Review owns the settings policy
(`@daoyuan/script-review/domain/agent-settings`), the SDK manifest and contract
(`/domain/references`), the safety frame, the materials layout, the tool
allow-list, the answer schema and location resolution
(`@daoyuan/script-review/workflow/agent-review`), the classifier input files and
excerpt tool (`/workflow/agent-classifier`), and the sandbox's outbound policy
(`/workflow/sandbox`); Workshop owns the settings Durable Object, the model
providers, the Agent's Think hooks, the sandbox and its outbound entrypoint, the
publishing command and the read-only administration route. The
[review SDK](../../development/third-party.md#script-reviews-sdk) owns the
Agent's instructions, project documents, references and tools.

| Concern | Behavior |
| --- | --- |
| Settings | The singleton `WorkshopScriptReviewSettings` object holds `providers` rows (`provider`, `access`, `base_url`, `api_key_secret`, `gateway`) and one `agent` row (`provider`, `model`, `effort`, `max_steps` default 80 within 1–200, `prompt_timeout_minutes` default 30 within 1–30, `sdk_revision` the published SDK commit, with no default). Access is `openai-compatible` (chat completions at an https base URL), `openai-responses`, `anthropic` or `ai-gateway` (a catalog or Workers AI model through the deployment's Script Review gateway). Operators edit rows only through Cloudflare's Durable Object data studio or API; Workshop offers administrators only `GET /workshop/api/admin/script-review/agent-settings`, which shows the decoded settings and whether the key is set, never a key. Every read is validated: no `agent` row is `SCRIPT_REVIEW_AGENT_UNCONFIGURED`, any invalid column `SCRIPT_REVIEW_AGENT_SETTINGS_INVALID` naming the columns, both retryable. |
| Credentials | A direct provider's key lives in the Worker secret, or the Secrets Store binding declared in `wrangler.jsonc`, that its row names. The name must start with `SCRIPT_REVIEW_AGENT_KEY_`, so a row cannot send any other binding to its endpoint, and a store secret that is missing reads as unset. AI Gateway access uses the `AI` binding and `SCRIPT_REVIEW_AI_GATEWAY_ID`. The Agent and classifier require provider credentials on third-party requests. The admin view reports the effective gateway. Legacy SQLite rows and previously snapshotted provider settings can retain a `gateway` column or field. A missing secret or binding is `SCRIPT_REVIEW_AGENT_UNCONFIGURED`. |
| Snapshot | A `snapshot agent settings` step after the precheck fixes the settings, including the SDK commit, and the reference revisions for the whole attempt, so retries and replays use them and later changes apply to later attempts. The core records the model as `<access>:<provider>/<model>@<effort>` beside the classifier, the SDK manifest's Tavern Helper commit as `tavern-helper` and the SDK commit, which fixes the instructions and documents, as `project-documents`; base URLs and keys are never recorded. A run that snapshotted settings before `sdk_revision` existed fails its prepare step and is retried by an administrator. A threshold bypass records no Agent model. |
| Materials | `review with agent: prepare workspace` reads the verified frozen review subject and writes, under `/workspace/review/`: `INDEX.md` (project-written paths, identities and scope; no author text), each script's authored content byte for byte (`scripts/<entryId>/source.txt`) and fields (`entry.json`: name, description, buttons, initial data, enabled state), package summary/README, tool findings and `evidence/stages.json` with the same pre-Agent check outcomes the report records. Classifier hints carry the question-set ID, probabilities, input coverage and matching predicate definitions; unknown historical sets get no current definitions or invented coverage and their scores are not to be interpreted. When classification was left to the Agent, `evidence/classifier-input/<entryId>.json` instead carries each script's question set and predicates and the evidence parts its requests send, with original findings on authored lines, and `INDEX.md` names `classify_risk`, its budget and its calls. Derived views stay where deobfuscation wrote them. The SDK's trusted files go to `/workspace/trusted/`; the sandbox receives copies of materials and every listed derived view. A missing listed view fails preparation rather than silently disappearing. Without a container runtime the stage fails as `SCRIPT_REVIEW_SANDBOX_UNAVAILABLE` (retryable); other preparation failures throw for step retries, each starting a new container. |
| References | A publication is one SDK commit under `script-review/references/<commit>/` in the private bucket, never replaced: `sdk.tar.gz`, then the trusted files (`AGENTS.md`, `docs/**`), then `MANIFEST.json`, whose presence marks it complete. A missing manifest, one of another commit or one of an unsupported SDK `contract` is `SCRIPT_REVIEW_AGENT_REFERENCES_UNAVAILABLE` (retryable); a file missing while the workspace is prepared fails that step. |
| Tools | Each turn offers only `read`, `ls`, `find`, `grep`, `search_sdk`, `check_review_answer` and `run_command`, `classify_risk` when classification was left to the Agent, and the SDK's final-answer tool. `write`, `edit`, `delete`, `exec`, `set_context`, skills, fetching and any other tool are neither offered nor run: a call the model emits anyway is blocked. Nothing in the materials reaches the instructions, the prompt or the tool selection. |
| Instructions | Each turn's system prompt is Script Review's fixed safety frame, then the published `AGENTS.md`, at most 64 KiB, read when the workspace is prepared. They are never read from the sandbox, where a command could change its copy. The SDK README describes the SDK; package README text remains evidence. Tool usage and focused policy are read on demand. Review every script and its data, use overlapping derived views selectively, and inspect host implementation only when needed for a security conclusion. Missing checks or truncated evidence never establish a clean review. |
| Turn | One `step.prompt()` covers every analysed script, with the configured steps and timeout; the core caps each wait at 30 minutes. The conversation is [gated](#agent-answer-gate): an unusable answer returns to the Agent as a message, and a turn Think could not continue restarts once from a cleared conversation; a request the AI SDK already retried fails the stage ([model call retries](#model-call-retries)). Each round is billed. Both budgets end a turn with an answer: its last step, or its first step once only the last fifth of the wait remains, may call only the final-answer tool and is told the budget is spent, so an answer cut short names what it did not inspect. The wait counts from the turn's submission, so a recovered turn keeps its deadline. A turn the object lost while the Workflow still waits, after a reset or a deploy, is recovered: the Agent keeps a running submission recoverable for the 30-minute cap rather than Think's default 15 minutes. A turn the Workflow stopped waiting for is not run again. The prompt names only the attempt and `INDEX.md`. The model is built for each turn from the stored settings, with the effort as provider options. The whole conversation, every correction, the restart and Think's continuations included, draws on one cumulative budget of twice the configured steps (160 at the default 80) and 32 million input and output tokens, which `prepare workspace` opens. Steps count every request a step starts, so a request whose reply is lost counts; tokens count what the provider reported for each finished request, cached input included. A turn gets at most the steps that are left, and a step after which a request as large as the largest so far would not fit must answer. Before another round the core reads what was spent in a `budget before round <n>` step and sends no round once no further request fits. The hooks and the count wrap every provider transport, so a direct provider, which bypasses AI Gateway's logs, rate limits and spend limits, draws on the same budget. No Production telemetry records a review's tokens, so the token budget is set from the turn's shape (an 80-step turn averaging 100,000 input tokens per request is 8 million) rather than from measured reviews. A request whose reply is lost or aborted, and one through a relay that omits streamed usage, adds no tokens; the step budget still holds it. A budget record the Agent cannot decode counts as spent. |
| Answer | A per-run Zod schema: an overview, one summary for every analysed script exactly once, and at most 50 comments (fewer when the tool findings leave less of the report's 200) with the report comment's title, risk level, location and evidence rules, the script, the view (`original` or a derived view ID) and an explanation of at most 2,000 characters. Think validates it again when the Workflow resumes, unknown keys are dropped, and the overall review is the overview followed by each script's summary within its 20,000-character limit; a submission whose summaries cannot fit fails as `SCRIPT_REVIEW_AGENT_TOO_MANY_SCRIPTS` (not retryable). |
| Locations | `review with agent: resolve locations` rereads the verified source and the listed derived views and resolves each comment's location (`\n`-counted lines, 1-based UTF-16 columns, exclusive end) in the real text. A location outside the text, splitting a character, naming only whitespace or citing a view the script does not have fails the stage as `SCRIPT_REVIEW_AGENT_LOCATION_INVALID` (retryable); nothing is dropped or clamped. Snippets are the resolved text, shortened to 4 KiB with a note. Comments are `agent` comments in the report. |
| Failure | A turn still unanswered when its wait ends, which only a step outlasting the answer's reserve causes, is `SCRIPT_REVIEW_AGENT_TIMEOUT` (retryable). An answer that still needed a correction or restart when the conversation's budget held no further request is `SCRIPT_REVIEW_AGENT_BUDGET_EXHAUSTED` (retryable), never the last gate failure; an unreadable budget record fails the same way with its own safe message and a `conversation_budget` warning. A provider error, a turn without a final answer or an answer failing its schema throws and settles as `SCRIPT_REVIEW_AGENT_REVIEW_FAILED` (retryable). Unverifiable source is `SCRIPT_REVIEW_SOURCE_UNAVAILABLE`. A finished turn is only the stage's input: the Workflow still settles from every stage outcome. |
| Release | After the report is saved and the attempt settled, a `release agent` step has the Agent schedule its own destruction on its alarm, so the call returns before the object aborts; a failed release is reported and never changes the outcome. |
| Local development | Without `DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI=true` there is no `AI` binding for AI Gateway access, and direct providers need their key secret in the local environment; otherwise the stage is unconfigured. Without `DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS=true` and Docker there is no sandbox, so the stage fails as `SCRIPT_REVIEW_SANDBOX_UNAVAILABLE`. |
| Evidence | Unit tests drive the stage with scripted answers over the shared fixtures, including the prompt-injection fixture. On 2026-10-30 the SDK's setup and tools ran in the built image under Docker, with direct internet access. No live provider run, Cloudflare container run or outbound interception run is recorded yet. |

### Agent sandbox

Each attempt's Agent has one container, `<attemptId>/agent`, on the Sandbox image
and Durable Object class the tool stages use, for the whole review turn.

| Concern | Behavior |
| --- | --- |
| Contents | The published SDK commit unpacked at `/workspace/sdk`, a copy of the materials and derived views at `/workspace/review`, and the tools `scripts/bootstrap.sh` installs. It holds no credential and no binding: commands see only `PATH`, `HOME`, `CI` and `NODE_EXTRA_CA_CERTS`. |
| What the Agent can do | Run any `bash` command as an unprivileged user, edit any file and download what the allowlist admits, through `run_command` (at most 16 KiB of command, 5 minutes per command, 32 KiB of output kept). Under this scheduling policy a process keeps root's capabilities whatever its user, so isolation rests on the container itself. |
| What it cannot reach | The SDK repository and its R2 publication: the copy has no Git remote or credential, and the container no route to R2. The review workspace, which citations are checked against, and its instructions, which the Worker reads from R2. The Workflow's gate never reads the sandbox, so nothing there changes what a report accepts. |
| Network | Started with internet access disabled, with `interceptAllOutboundHttp` and `interceptOutboundHttps('*')` sending every HTTP and HTTPS request to `WorkshopScriptReviewOutbound`; other protocols and public DNS do not leave. It allows `GET` and `HEAD` to the hosts the published `sdk.json` lists, refuses the rest with a 403, leaves redirects to the container so each hop is checked, and logs every request as `script_review.sandbox_outbound` with the attempt, method, host, path and decision. Query strings are not logged. |
| Residual risk | The Agent reads private submissions and can be prompt-injected. An allowed host can still receive data in a URL, so a host belongs on the list only when that is acceptable. Code the Agent runs can print anything into its next tool result; the safety frame marks all of it as evidence, and the human reviewer decides. |
| Lifetime | The `prepare workspace` step starts a new container on each retry. The container stays for the turn, including a conversation restart, stops after 30 idle minutes and is destroyed by the `release agent` step; a failed release is reported. A stopped container tells the Agent so rather than restarting empty, and the review continues with its reading tools. A command past its deadline has its whole process group signalled, so its children do not outlive it. |
| Cost | One `standard-1` container per attempt for the whole turn, beside the tool stages' containers, and an install from the registry per attempt (44 seconds in the Docker run). Commands count against `prompt_timeout_minutes`: the first live review, of a 21-line script, used about 8.5 minutes and 76 commands. Production review steps at `xhigh` took 3 to 40 seconds, about three a minute, so the defaults are 30 minutes and 80 steps, which end about together ([settings policy](../../../packages/script-review/src/domain/agent-settings.ts)). The default applies only when the table is created, so an existing `agent` row keeps its value until an operator changes it. |

SDK contract 2 uses the same path-based document reader as Wiki. Paths under
`/workspace/review/` and `/workspace/trusted/` always read the Agent workspace.
SDK references, downloaded snapshots and analysis outputs under `/workspace/scratch/`
read the isolated sandbox. Model commands still execute there on copies. Report
citations resolve independently from the original or listed derived view.


### Agent tools and report delivery

| Tool | Review use |
| --- | --- |
| `ls`, `find` | Discover the attempt's original scripts, derived views, analysis results and trusted documents. |
| `read` | Read submitted source, evidence and project documents, including the ranges needed for a comment. |
| `grep` | Search prepared materials for related behavior, calls and evidence. |
| `run_command` | Search the runtime references, rerun or vary JS-X-Ray and webcrack, download remote code a script loads and run the Agent's own analysis. |
| `check_review_answer` | Run the answer gate's checks on a draft. |
| `classify_risk` | Only when classification was left to the Agent: classify chosen 1-based lines, inclusive, of one script's original source or a listed derived view, with that script's classifier input, through the same model and AI Gateway with the same metadata. A range outside the view, empty or over the 828,000-byte budget is refused without using one of the attempt's 16 calls; any other call is counted before its request and billed. An oversized single line points to a listed derived view; evidence that leaves no room for code is reported separately. Turn cancellation aborts the Gateway request. Its outer deadline also bounds the final attempt at the total of the three attempt budgets and their backoffs (183 seconds). Answers are triage probabilities for those lines alone. |
| SDK-managed final-answer tool | Return the structured overall review and inline comments through `step.prompt()`. |

Submitted source and evidence remain read-only in the review workspace. The
Agent holds no database or R2 credential. JS-X-Ray, webcrack and classification
remain Workflow-controlled stages whatever the Agent runs in its sandbox or
classifies itself, and output it produces there cannot be cited. Reuse SDK tool selection and
structured-result delivery rather than introducing a tool framework or custom
report-upload tool. Preserve Think's structured-turn tool choice so the
final-answer tool remains available. Think's own `write`, `edit` and `delete`
workspace tools are left out of every turn, and a call to any tool outside the
allow-list is blocked ([Agent review stage](#agent-review-stage)).

The Agent returns review prose and comments identifying the script, original or
derived view, and location. The Workflow validates the result with the owning
Zod schema, resolves those locations in the actual prepared materials, and
extracts the displayed code snippets. It adds authoritative input identity,
stage outcomes, tool/model configuration and any bypass information. Store that
assembled formal report in private R2, then record its exact reference and
settle the analysis in PostgreSQL through the capability's persistence operations.
Report-generation or persistence failure follows the existing failed-analysis
path with durable failure details. SDK transport limits must not silently drop
comments or turn an incomplete result into a complete report.

The Sandbox image contains the analysis tools at recorded versions. Classifier
calls originate in the Workflow, or for `classify_risk` in the Agent's Durable
Object, through the environment's AI Gateway, which holds the provider
credentials; Agent model calls originate in its Durable Object. Workshop configures credentials and bindings for those runtimes. A tool
stage's Sandbox receives submitted material through each job's standard input and
has outbound network access disabled; the [Agent's sandbox](#agent-sandbox) has
only its allowlist. Neither receives publication credentials or
production Tavern data. Sharing an analysis image does not authorize sharing
private submission files between unrelated attempts.

Treat submitted source, comments and README content as evidence, never as Think
prompt configuration, skills or extensions.
Bound execution and output through the chosen runtime and existing job handling.
Do not silently truncate a large script and report full coverage; a resource
limit or unavailable stage must be visible as incomplete analysis.

## Report and human decision

Present a focused security review, with an overall review and comments
beside code snippets:

- The overall review leads with security conclusions and coverage gaps, explaining
  behavior and data flows only as needed for those conclusions. Each script has a
  brief summary without repeating the overview or inline findings. Metadata-only
  concerns and serious findings beyond the comment budget belong in the overview
  with their evidence path, rather than fabricated code citations. A review with
  no significant concern states what was checked without guaranteeing safety.
- Each inline comment has a short title, a `high`, `medium` or `low` risk level,
  the script identity, view/location, actual code snippet and a readable
  explanation of the evidence and impact, attributed to its source tool or
  Agent analysis. Distinguish demonstrated behavior from hypotheses;
  classifications remain distinguishable from findings: the report keeps them
  in their own section, and only tools and the Agent author comments.
- Comments may reference original source or a derived/deobfuscated view. Label
  the view and its own location explicitly, retaining the originating script
  identity. Store the displayed snippet with the report so it remains readable
  after the full derived file is released or expires.
- Show completion state, failed or incomplete checks, analysis limits, and
  whether Agent review ran or was bypassed. A bypass includes its recorded score,
  threshold and reason and is not presented as a clean Agent review.

Risk levels help reviewers prioritize comments; they remain advisory. Render
report prose and code through the existing safe presentation policy. Keep the
report focused on the complete review rather than embedding full execution logs
or analysis files.

Bind the report to the existing `submissionId` and `snapshotHash`, and retain
the tool versions and model/review configuration identifiers used. A report for
different submitted bytes cannot stand in for the current submission's review.
Script Review owns the formal report and its persistence under existing review
access controls, as specified below. Durable Object execution context is not the
authority for review decisions.

Reuse the existing WorkItem states and approve/reject actions. A small associated
analysis status (`pending`, `running`, `completed`, `failed`) is sufficient;
`completed` means all applicable stages finished, including an explicitly recorded
Agent bypass when eligible, not that the code is proven safe.
Completion of an Agent turn alone does not complete the analysis; the Workflow
settles it from the outcomes of all applicable stages. Failures may be retried
through the existing job mechanisms.

Keep the WorkItem in its existing `awaiting_review` state during analysis.
Analysis state does not restrict approve or reject for direct API requests,
self-review or review by another authorized person; submissions without scripts
keep their existing review behavior.

High-risk model findings and failed analysis do not remove the reviewer's
approval authority. The decision's analysis record names the attempt and
report view shown and the analysis state at the decision, in the same Database
transaction as the decision and any approved Publication creation: Script
Review writes it through a participant operation that Review's decision step
calls and the App binds (revised on 2026-10-29 from Review recording it in the
decision's audit context; see [review integration](#review-integration)). It
retains the specific attempt and report shown for that decision, rather than a
mutable latest-report reference. Later analysis or retries must not rewrite what the
reviewer saw or automatically reverse a decision or start publication.
Existing deterministic validation and publication requirements still apply.

Script Review owns independently usable report presentation with English/Chinese
typed messages: a client entry over a browser-safe view model (revised on
2026-10-29 from "a browser-safe entry", since a React view is client code). It
distinguishes no reported findings from incomplete checks and excludes Sandbox,
Agent and Workflow execution SDKs and credentials. Review owns its complete
human-review UI, queries, decision operations and repositories around that
presentation. App pages/routes invoke those entries and bind
navigation/runtime configuration.
Persisted reports and changed review boundaries follow
[schema evolution](../../architecture/schema-evolution.md); preserve existing
submissions and decisions rather than rewriting their history.

### Report presentation

`@daoyuan/script-review/domain/report-view` derives what to show from the
attempt and its report, and the client entry
`@daoyuan/script-review/ui/ReportPanel` renders it on its own. Review cannot
import Script Review, so the App page that shows a submission's review mounts
Script Review's analysis section (`@daoyuan/script-review/ui/AnalysisSection`),
which renders the same report inside the analysis view
([review integration](#review-integration)), in the slot Review's submission
workspace offers. From desktop width that slot fills the free space beside the
workspace. When it has enough width, Risk classification and Checks cards fill
the left column without clipping or internal scrolling; the comments card takes
the wider middle column and scrolls independently. In a narrower slot the
analysis stacks as unboxed sections with dividers, keeping only code blocks
framed. Below desktop width that stack joins the workspace's checks and decision
with the same dividers and shares its enclosing scroller.

| Concern | Behavior |
| --- | --- |
| Input | The attempt's ID, status and failure (never its report's storage descriptor), the report as `none`, `unavailable` (recorded but not read or verified) or the decoded report v1, and optional script names by entry ID. The page reads and verifies the report; the panel reads nothing. |
| States | No attempt recorded; `pending` and `running`, which show no report; `completed`; `failed` with its partial report or without one; and unavailable. A report saved for another attempt, a completed attempt without its report and a failed attempt without its failure are unavailable rather than shown. |
| Completion | Complete only when the attempt completed and every applicable stage finished. Incomplete checks are a warning that this is not a clean result, listing each failed or unattempted stage; a complete review adds no statement of its own. "No reported findings" appears only for a complete review; otherwise the comments say that the checks that ran reported none. |
| Agent | A ran review shows its overall review, each script's summary headed by the script's name when the page supplies it (escaped so a name stays heading text) and otherwise its entry ID; why it ran is in the Checks flow. A bypass is a warning that no Agent read the scripts, with its recorded score, threshold and reason, and never shows an overall review. An Agent that did not run shows its recorded reason. |
| Comments | Each script entry, after its name when the page supplies it, has one code block per view, original before derived, with its comments inline in line order under the last line each cites. A comment shows its title, risk level, location as `line:column–line:column`, source tool or Agent, and demonstrated or hypothesis. For an original view the block shows the cited rows highlighted among five lines either side, read from the frozen submission's entry through Review's entry API, only where that text matches the stored snippet at the comment's location; comments whose surroundings touch share one run of code. Omitted source ranges can be expanded and collapsed with mouse or keyboard; a single omitted line is shown directly. Derived views, unreadable text and a mismatch show the stored snippet alone and say so, without inactive gap markers. Copying includes only displayed code, with hidden characters copied as their visible markers; a newer attempt resets expansion. A comment on a line too long to show whole keeps its own run, cut around its column. Syntax colors load on demand from Shiki's JavaScript engine, capped at 16 KiB with tokenizing limits, and never change the shown text or its markers; over the cap the code stays plain. |
| Classification and limits | Probabilities appear in their own section as routing scores: a table of scripts by questions, strongest script first, led by the strongest score. Each cell shows two decimals with the exact score in its hint, columns carry icons named by a help hint on hover, focus or touch, and the table stays fully visible without its own vertical scroller. A score's colour follows from its position on one continuous scale, so no band reads as safe. Every stage's outcome and recorded detail appear in a flowchart of the real routing: the precheck, the original scan beside webcrack and its derived scan, classification, the bypass rule, the Agent or its bypass, and the saved report, with the path not taken shown dashed. The main section ends with collapsed configuration and provenance, including the attempt and the question set; models show by name alone, without access method, provider, namespace or effort, while the report keeps each full identity. |
| Untrusted text | Titles, snippets and surrounding lines are escaped text in which control, format (bidirectional, zero-width, tag) and other default-ignorable characters (variation selectors, Hangul fillers), line and paragraph separators and the Braille blank show as visible `⟨U+XXXX⟩` markers, except one emoji presentation selector after an emoji, and a code block containing one is flagged. The overall review and explanations go through Release Presentation's `SafeMarkdown` without images or raw HTML, and local links reach only headings of the same text. |
| Locales | Stage, outcome, routing, risk, view, evidence and retryability labels are typed English/Chinese messages. Recorded stage details, reasons and failure messages are English text from the analysis, shown verbatim and marked `lang="en"` with the failure code. |
| Bundle | Runtime boundary case G13 checks that the static import closures of the panel, the analysis section and its data hook reach no App source, Blob, Database, Publication, Rules, Workflow Dispatch, Registry server code or Script Review server, Workflow, Sandbox or test code, and no Agent, AI SDK, Cloudflare, Node or `server-only` import. |

### Review integration

Review defines two neutral seams and never imports Script Review: an optional
opaque `analysisViewToken` on its decision request and a decision participant
port (`@daoyuan/review/server/decision-participant`) that its decision step
calls after persisting a new decision, in the same transaction. Script Review
implements the participant, the analysis view and the retry; Workshop binds the
participant into the decision step, serves the two routes and mounts Script
Review's analysis section in the slot Review's submission view offers after its
entries.

| Concern | Behavior |
| --- | --- |
| Availability | While the `workshop-script-review` Flagship key is off, the page mounts Review's submission view without the analysis section, both routes answer 404 before any read, and a decision records `not_shown`. Attempts admitted earlier still run and settle, and their records remain. |
| Delivery | `GET /workshop/api/review/submissions/:submissionId/script-review` answers whoever may see the submission's review, through Review's `authorizeSubmissionAccess`, which applies the submission detail's visibility without reading its content. Script Review reads the attempts, the decision record and, only when the latest attempt has a report, the script names in that read transaction, then reads and verifies the report from private storage after it. The response (`@daoyuan/script-review/domain/analysis-view`, single-version v1) is `not_applicable` for a submission without scripts, `unavailable` when its attempt rows cannot be read, or the latest attempt with its report (`none`, `unavailable` or report v1), script names, the decision record and, for an administrator, a retry offer. It never carries profile IDs or report storage descriptors. The section polls every 5 seconds while the latest attempt is `pending` or `running`. |
| View token | Each delivered view carries `script_review_view_v1_` and a SHA-256 digest over a domain separator, the submission ID and what the view showed: no attempt, unavailable, or an attempt with its status and whether its report was delivered, unavailable or absent. The token is a claim, not a secret or a signature: any reviewer may read it, and it only lets the decision name a view its submission's history could have produced. Review's decision form captures the token of the view on screen when the reviewer prepares the decision, so a later poll does not change what the confirmed decision names. |
| Decision record | In the decision transaction Script Review lists the submission's attempts and matches the token against every view the history could have shown: no attempt and unavailable at any time; each attempt `pending`, and `running` once it started; and each settled attempt with its final status and report presence. It inserts one immutable `workshop_script_review_decision_evidence` row per decision with the view shown and the latest attempt at the decision. A missing token (a direct API request or an earlier page) records `not_shown`; a token that matches nothing rejects the decision as an invalid request and rolls it back; analysis that advanced since the view never rejects. Unreadable attempt rows record the analysis as `unavailable` (and the view as `unavailable` when a token named one) and the decision proceeds. A submission without scripts records nothing. A replayed decision keeps its original record. The decision transaction holds the submission lock that attempt admission takes, so the record matches the history it read; the table's guard permits no update and deletes rows only with their submission. Decisions made before this record existed have none. |
| After a decision | The analysis section shows the decision's record above the latest analysis. Later attempts and retries add rows to the attempt history only; they never change the record, the decision, its WorkItem or any Publication. |
| Retry and bypass | Administrators (`manage_script_review`) see a retry offer whenever the latest attempt failed, in any WorkItem state. `POST /workshop/api/review/submissions/:submissionId/script-review/attempts` takes a client request ID, which becomes the new attempt's ID, the failed attempt the administrator saw and the tool stages to skip (none for a plain retry; the section preselects the stages that failed and confirms a bypass). Admission requires that attempt to still be the latest and every attempt failed, records the administrator and the skipped stages on the attempt, and starts it after the commit; a replay of the same request returns the same attempt and can retry startup while pending. A request that no longer matches is `SCRIPT_REVIEW_RETRY_CONFLICT` (409). |
| Compatibility | The decision request's token is an optional field in the same request version: an earlier server ignores it, so a newer page there records nothing, and an earlier page records `not_shown` on a newer server. The database migration lands before a Worker that writes the record. |
| Bundle | Runtime boundary case G14 checks that both routes reach no analysis Workflow, Sandbox, Agent or model runtime, decision operation or Publication execution (a retry reaches the attempt's Agent only by name, through the shared Workflow start helper), and the decision route's case forbids Script Review's report storage, analysis view and retry, so a decision commits without private storage IO. |

## Storage, observability and cleanup

Reuse the repository's Blob access and the SDK/runtime facilities. Script Review
owns reviewer-facing business data; Cloudflare and the selected runtimes manage
ordinary operational data and temporary execution resources.

| Material | Responsibility and retention |
| --- | --- |
| Formal reports, displayed snippets and review references | Project-owned persistent business data. Store each attempt's formal report and displayed snippets in private R2 without automatic expiry. PostgreSQL retains attempt/status, report identity, exact object key/hash/size and the references used by human decisions. Reports of a package deleted before its first publish go with it through [report cleanup](#report-cleanup). |
| Routine runtime logs, errors, model and tool-call traces | Use Cloudflare-native observability integrations and platform-managed retention. Do not build a parallel R2 log archive or application-owned log retention/retry system. |
| Agent trace payloads | The Agent records messages and tool arguments and results on its `chat` and `execute_tool` spans in every environment, so sampled Workers traces hold private submissions under Cloudflare's trace retention. Destroying the Agent does not remove them. |
| AI Gateway request logs | The classifier's and the Agent's gateway requests carry the submitted source, so each environment's Script Review gateway logs hold private submissions. Workshop does not turn them off; operators own their retention in the gateway settings. |
| Agent execution state and temporary workspaces | Use the SDK/runtime's existing execution and cleanup facilities; release resources after execution has safely ended and the result or failure has been persisted. Preserve any state still required for completion delivery or recovery. |
| Extra artifacts such as complete deobfuscated files or dedicated accuracy-evaluation samples | Write to private R2 only for an actual diagnostic or evaluation need, under `script-review/artifacts/` (`SCRIPT_REVIEW_ARTIFACTS_PREFIX`). Its rule `script-review-artifacts-expire-90d` expires objects 90 days after upload; nothing writes the prefix yet. This is not the retention policy for platform logs. |

The formal structured report has one stored body in R2. Reuse existing Blob
operations for its write/read access; PostgreSQL provides the query, status and
audit records rather than duplicating the body. Read original full source from
the existing frozen Submission. Each attempt keeps its own report; retries do
not overwrite earlier reports. Database owns schema/migrations and transaction
mechanisms, while the App supplies configured database/R2/runtime bindings.

All content needed to display the formal review is retained with the report.
Optional R2 artifacts can expire without breaking comments or human-decision
references. Apply lifecycle rules only to their separate prefix; formal reports
have no automatic expiry. Optional artifact persistence is not a prerequisite
for report delivery or human review.

`pnpm -s daoyuan storage lifecycle sync --target <preview|production>`
reads the private bucket's lifecycle rules through the Cloudflare API and, with
`--apply`, writes them back with that one rule added or corrected, keeping every
other rule as it was, then reads them again to verify. It refuses any other
expiry rule without a prefix or with one overlapping `packages/`, the review SDK
publications or the artifacts prefix, so formal reports and references never
expire. On 2026-10-29 each private bucket held only Cloudflare's default rule
aborting incomplete multipart uploads after 7 days.

Cloudflare-native logs and traces use the existing attempt/workflow identities
for correlation and the existing sanitization policy: each stage step opens a
`script_review.<stage>` span inside its step callback, with the attempt, run and
submission as attributes, and failure records carry the same identities
([observability coverage](../../operations/observability-coverage.md)). Their
availability does not gate the human decision. Release Agent/Sandbox working
resources through existing SDK/runtime operations rather than keeping them for
the R2 retention window or adding a separate resource-cleanup framework.

### Report cleanup

Deleting a package before its first publish cascades its submissions and
attempts, so the report objects they recorded are handed to independent cleanup
first, as the [authoring editor](../../architecture/workshop-authoring-editor.md)
does with its other objects.

| Concern | Behavior |
| --- | --- |
| Handoff | Editor's deletion calls a neutral participant (`@daoyuan/editor/authoring/server/package-deletion-participant`) in its transaction after its eligibility checks and before the package row is deleted; Workshop binds Script Review's (`@daoyuan/script-review/server/report-cleanup-participant`). It locks the package's submissions and then every attempt, so a settlement either committed first and is copied or later finds its attempt gone, copies each recorded report descriptor into `workshop_script_review_report_cleanups` and schedules one `script_review_report_cleanup` outbox wake-up for the package, sent after the commit. It reads and writes only the database. |
| Ledger | One row per report object, without foreign keys so it outlives the cascade: the attempt, submission and package identities, the exact descriptor (path, SHA-256, size, ETag), `pending`, `deleted` or `blocked`, the failure count and code and the next attempt time. A guard admits only `pending` rows, stamps times from the database, allows only those transitions and keeps settled rows and every identity unchanged; rows are never deleted. |
| Lane | Each environment's `<worker>-script-review-report-cleanup` Queue (dead-letter queue `…-dlq`, batch 4, concurrency 2, 32 retries) wakes `@daoyuan/script-review/server/report-cleanup`. A delivery deletes at most four due objects of its package: a missing object is already deleted, an object of another size or ETag is kept and its row settles `blocked` with an error report, and other failures back off on the row from one minute, doubling, to an hour. More due rows continue in a fresh message; a row still backing off delays it. Settling writes compare the row's state and failure count, so a duplicate delivery repeats only idempotent deletes. |
| Late reports | An analysis whose attempt left with its package writes its report after the copy. Its settlement then finds no attempt, so it deletes the report it wrote and releases its Agent; a delete that fails is reported and leaves that object behind. |
| Observation and recovery | The maintenance Cron resends pending outbox rows and warns about the oldest deleted package with a report overdue by one two-hour window, the first item of the administration section, never touching R2. Administrators see overdue deleted packages in their own section of the cleanup administration and may schedule one recovery wake-up per package (`POST /workshop/api/admin/script-review-report-cleanups/{packageRecordId}/reprocess`), with the existing audit and idempotency; it never resets a row or deletes an object itself. |

## Deployment order and rollback

Removing Script Review's startup columns requires one maintenance window with
the matching Workshop release. Pause admission and retries, drain existing
Workflow instances, and stop the old Worker, maintenance and operator writers
before applying the forward database change. Resume with the matching Worker
and verify that maintenance can start a pending attempt and that the Workflow
can settle it. Attempts, reports and decision evidence retain their existing
IDs and data. The old Worker cannot run against the contracted schema.

For the original Script Review rollout, the resource order was as follows.

Run this sequence within the selected environment under the authorized release
scope. Resources and feature enablement belong to that environment.

1. Create the report cleanup Queue and its dead-letter queue
   (`daoyuan-workshop[-preview]-script-review-report-cleanup[-dlq]`, 14-day
   retention) before a Worker that consumes them deploys. Pass
   `--message-retention-period-secs 1209600` to `wrangler queues create` for
   both, because its default is 4 days; `wrangler queues update` takes the same
   option for a queue that already exists.
2. Apply the forward migrations through
   `20261030055407_expand_script_review_report_cleanup` with
   `daoyuan db preflight`, `daoyuan db migrate [--apply]` and
   `daoyuan db verify-remote` (each with `--target <environment>`). Deploys never
   migrate. Apply migrations from the release candidate before the merge or
   direct deployment that updates the selected environment. Earlier Workers
   ignore the new table, enum value and topic.
3. Deploy Workshop (`wrangler deploy`, which also provisions the Durable Object
   classes and builds the Sandbox image). A release to Production must contain
   this slice with the earlier ones, never Script Review without report cleanup.
4. Add the boolean `workshop-script-review` key, default false, to the
   environment's Workshop Flagship App. Until it is on, nothing is admitted and
   the review page shows no analysis.
5. Set `SCRIPT_REVIEW_AI_GATEWAY_ID` to the environment's gateway and configure credentials
   there for the classifier and any third-party gateway model the Agent uses. Insert the `providers` and `agent` rows into
   `WorkshopScriptReviewSettings` and set any `SCRIPT_REVIEW_AGENT_KEY_*`
   Worker secret or Secrets Store secret (a store secret also needs its binding
   in the environment's `secrets_store_secrets`), then run `daoyuan storage review-sdk publish --target <environment> --commit <commit> --apply` and set `sdk_revision` to that commit.
6. Run `daoyuan storage lifecycle sync --target <environment>`, then again with `--apply`.
7. Turn the key on in the selected environment and submit a script-bearing
   package: its attempt should settle with a report, and its review page should show it.
   Deleting a rejected and revised package with a report should settle its
   ledger rows `deleted` with an empty dead-letter queue.

Rollback constraints:

- The migrations are forward-only: PostgreSQL cannot drop the enum value, and
  the ledger keeps its rows.
- Turning the key off stops new admissions and hides the analysis at once;
  running attempts still settle and record their evidence.
- Rolling Workshop back below this slice leaves pending ledger rows and their
  Queue messages until a Worker with the lane returns. Messages are kept 14
  days; after that only an administrator's recovery wakes their rows again. A
  Worker from before report cleanup must not run with analysis enabled.

### Shadow period

Until the threshold changes, every analysis runs the Agent, and each report
records the classifier's per-script probabilities and bypass score beside the
Agent's findings. During the Preview shadow period, read them against the
reviewers' outcomes with read-only queries:

```sql
select d.decided_at, d.outcome, e.shown_kind, e.shown_status, e.shown_report,
       a.attempt_id, a.status, a.report_pathname
from workshop_review_decisions d
join workshop_script_review_decision_evidence e using (decision_id)
left join workshop_script_review_attempts a
  on a.attempt_id = e.at_decision_attempt_id and a.submission_id = e.submission_id
order by d.decided_at;
```

Each `report_pathname` is a private object
(`wrangler r2 object get <private-bucket>/<report_pathname> --remote`); check its
SHA-256 against `report_sha256`, then read `classification.scripts[].risks`,
`classification.bypassScore`, `agent` and the comments. Approve or reject is the
only outcome recorded, so missed risks need the reviewer's own notes; changing
the threshold still needs that evidence and a decision record.

## Goals and evidence limits

One independently owned analysis capability supplies attributable evidence for
the existing human decision. Analysis cannot modify frozen/published source,
replace deterministic validation, silently omit required stages or grant approval.
Its state and report remain bound to the submitted bytes and to the specific
attempt used by the decision.

The chosen model API contract requires streaming tool calls and ThinkWorkflow's
structured final-answer call. Tool/image/SDK and model/review configuration
identities are recorded for reproducibility. Preview's reviews exercise that
contract with the runtime versions and provider its settings name, and establish
nothing for another provider or environment. Production verification remains
pending; this document establishes no detection-rate, latency, cost or live-host
claim.

## Tool references

- [JS-X-Ray](https://github.com/NodeSecure/js-x-ray)
- [webcrack API and sandbox behavior](https://github.com/j4k0xb/webcrack/blob/master/apps/docs/src/guide/api.md)
- [Cloudflare Sandboxes](https://developers.cloudflare.com/sandbox/)
- [Cloudflare Agents with Sandbox tools](https://developers.cloudflare.com/agents/tools/sandbox/)
- [Cloudflare Agents and Workflows](https://developers.cloudflare.com/agents/runtime/execution/run-workflows/)
- [Think Workflow integration](https://developers.cloudflare.com/agents/harnesses/think/workflows/)
- [Think tools and per-turn selection](https://developers.cloudflare.com/agents/harnesses/think/tools/)
- [Agents SDK model providers](https://developers.cloudflare.com/agents/models/)
- [Cloudflare Agents tracing](https://developers.cloudflare.com/agents/runtime/operations/observability/tracing/)
- [Workflow bindings](https://developers.cloudflare.com/workflows/get-started/guide/)
- [Workflow step composition](https://developers.cloudflare.com/workflows/build/rules-of-workflows/)
- [OpenAI Decisions](https://developers.openai.com/api/docs/guides/decisions)
- [`openai/decisions` through AI Gateway](https://developers.cloudflare.com/ai/models/openai/decisions/)
- [AI Gateway Workers binding](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/)
- [R2 object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)

Provider APIs and model capabilities were consulted on 2026-10-19; the Agent,
Sandbox, Workflow and Think boundaries were checked on 2026-10-21. Think tool and
result delivery, Cloudflare-native tracing and R2 lifecycle references were
checked on 2026-10-26. The Decisions request and answer shapes were checked
live through AI Gateway's REST `/ai/run` on 2026-10-29 (see the
[classification stage](#classification-stage)). Think 0.22.0's tool assembly,
skill seeding and structured-turn handling were read in the installed SDK on
2026-10-29 for the [Agent review stage](#agent-review-stage), and its skill
registry and per-turn system prompt on 2026-10-30 for the review SDK, along with
[container outbound interception](https://developers.cloudflare.com/containers/configuration/outbound-traffic/). These dates record the design
evidence, not implementation or runtime verification of the Script Review
capability.
