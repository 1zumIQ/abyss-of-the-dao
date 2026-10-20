# Workshop script security review

> Status: Draft; basic design agreed on 2026-10-19. Implementation pending.
>
> Decision timing and failure handling clarified on 2026-10-20.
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
| Trigger | A frozen Submission containing script entries, after existing Validation and before normal human review. Draft autosave does not trigger analysis. |
| Tool execution | JS-X-Ray, webcrack and the review client run in a Cloudflare Sandbox. |
| Classification | Clef uses the Cloudflare Workers AI API. It supplies categories and review priorities. |
| Agent | Uses an API supplied by the operator. Attempt review for every script-bearing submission, regardless of Clef classification; unavailable source or runtime is reported as incomplete analysis. |
| Decision timing | While analysis is `pending` or `running`, reviewers may inspect the submission and progress but cannot approve or reject. Both actions become available at `completed` or `failed`. |
| High-risk model findings | Advisory evidence. An authorized human reviewer may still approve. |
| Analysis failure | Show the incomplete checks and failure stage. Human review and approval may continue; record the analysis state at the time of the decision. |
| Existing validation | Deterministic publishing checks retain their existing authority. This feature adds no model-score approval gate. |

## Processing flow

```text
Existing Validation -> Frozen Submission
                              |
                    Sandbox: JS-X-Ray
                              |
                  webcrack when useful
                  + scan analysis output
                              |
                   Clef classification
                              |
                       Agent review
                              |
                 Saved report or partial evidence
                              |
                Human decision after analysis ends
                              |
                    Existing publication
```

1. Read the frozen submission and its script entries, including code, initial
   `data`, button configuration and the existing author description/README.
   Do not read a later mutable draft as the review subject.
2. Run JS-X-Ray against original code to collect suspicious patterns, imports,
   URLs and source locations.
3. Use webcrack when packed, minified or obfuscated code benefits from a readable
   representation. Scan the resulting analysis code as well. Keep the original
   code and each derived view distinguishable.
4. Send code and collected evidence to Clef for a fixed set of behavior/risk
   categories and probabilities. Classification guides the Agent; it does not
   skip the Agent or grant approval.
5. Give the Agent the original source, useful analysis views, findings, author
   intent and concise Tavern Helper API context. Require findings to identify
   the relevant script, source/view location, evidence and reason. Distinguish
   demonstrated behavior from a hypothesis requiring human judgment.
6. Save the report and show it in the existing review page. Normal processing
   supplies this report before the human decision. If a stage fails, retain
   available evidence and identify what was not completed; never present that
   result as a clean scan.

An individual tool failure does not short-circuit the remaining analysis.
If JS-X-Ray or webcrack fails, continue with the original source and available
evidence. If Clef fails, still attempt Agent review without its classifications.
Keep the attempt `running` while remaining stages are being attempted; settle it
as `failed` with partial evidence if a stage failed or could not be attempted.
Skipping optional webcrack because it is not useful is not a failure. If the
runtime or original source is unavailable, record which stages could not be
attempted and settle the attempt as `failed`; do not claim that Agent review
took place.

webcrack may evaluate code fragments while decoding obfuscation. That work stays
inside the Sandbox and does not become a full-script behavioral test. Derived
code is review material only: it never replaces the frozen or published source.

## Runtime and existing owners

Use one asynchronous review Workflow and one Sandbox analysis image. Reuse the
existing Workshop dispatch, storage, review and publication mechanisms. The
analysis is a Workshop review responsibility, separate from the shared rule
engine and from the Tavern installation runtime.

Create the associated `pending` analysis record in the submission-promotion
transaction. Dispatch it after commit and use durable recovery if dispatch is
interrupted. Extend the existing validation/publication dispatch and recovery
owners for analysis; do not add a separate job framework. Bound dispatch and
execution retries so an unavailable analysis eventually becomes `failed` rather
than remaining `pending` or `running` indefinitely.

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

The Sandbox image contains the analysis tools at recorded versions. Worker-side
code holds model credentials and mediates the allowed Workers AI and operator
API calls. The analysis environment receives the submitted material, not
publication credentials or production Tavern data. Agent tools read and search
analysis material; they cannot approve, publish or modify the submission.
Allow only the Worker-mediated model endpoints from the Sandbox and deny other
outbound traffic. Sharing an analysis image does not authorize sharing private
submission files between unrelated attempts.

Treat submitted source and comments as evidence rather than Agent instructions.
Bound execution and output through the chosen runtime and existing job handling.
Do not silently truncate a large script and report full coverage; a resource
limit or unavailable stage must be visible as incomplete analysis.

## Report and human decision

Keep the report small and directly useful:

- Completion state and any failed or incomplete stage.
- A behavior summary describing accessed data and effects.
- Findings with script identity, evidence location, reason and source tool.
  Clef classifications remain distinguishable from evidence-backed findings.

Bind the report to the existing `submissionId` and `snapshotHash`, and retain
the tool versions and model/review configuration identifiers used. A report for
different submitted bytes cannot stand in for the current submission's review.
Use existing PostgreSQL storage for status and report references, and private R2
for larger reports and analysis files. Apply existing review access controls.

Reuse the existing WorkItem states and approve/reject actions. A small associated
analysis status (`pending`, `running`, `completed`, `failed`) is sufficient;
`completed` means all applicable stages finished, not that the code is proven safe.
Failures may be retried through the existing job mechanisms. A retry before the
human decision follows the same `pending`/`running` decision restriction.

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
   and submissions without scripts do not start it. Interrupted dispatch is
   recoverable from the committed analysis record.
2. Original-code findings and useful webcrack output reach Clef and the Agent.
   Clef classification never suppresses the Agent review attempt. Individual
   tool failures retain partial evidence and still attempt the remaining stages;
   an unavailable runtime explicitly identifies stages that were not attempted.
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

Validate the chosen tool image in a real Cloudflare Sandbox and evaluate the
models on representative normal and policy-violating scripts before claiming
useful detection quality. No detection-rate, latency or cost claim is established
by this design. Implementation and runtime verification remain pending.

## Tool references

- [JS-X-Ray](https://github.com/NodeSecure/js-x-ray)
- [webcrack API and sandbox behavior](https://github.com/j4k0xb/webcrack/blob/master/apps/docs/src/guide/api.md)
- [Cloudflare Sandboxes](https://developers.cloudflare.com/sandbox/)
- [Clef on Workers AI](https://developers.cloudflare.com/workers-ai/models/clef/)

Provider APIs and model capabilities were consulted on 2026-10-19. Resolve exact
package versions and the operator-supplied Agent API contract during implementation.
