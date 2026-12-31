<h1 align="center">Abyss of the Dao</h1>

<p align="center">
  An open-source lore wiki, mod workshop and client scripts for SillyTavern and compatible Tavern hosts.
</p>

<p align="center">
  <a href="https://daoyuan.mayuworld.com"><strong>Wiki</strong></a> ·
  <a href="https://daoyuan.mayuworld.com/workshop"><strong>Workshop</strong></a> ·
  <a href="#for-agents">For agents</a> ·
  <a href="./RELEASE-CHANGELOG.md">Release notes</a> ·
  <a href="./docs/README.md">Documentation</a>
</p>

<p align="center">
  <a href="https://daoyuan.mayuworld.com"><img alt="Wiki status" src="https://img.shields.io/website.svg?url=https%3A%2F%2Fdaoyuan.mayuworld.com%2Fapi%2Fhealthz&amp;label=Wiki&amp;up_message=online&amp;down_message=offline"></a>
  <a href="https://daoyuan.mayuworld.com/workshop"><img alt="Workshop status" src="https://img.shields.io/website.svg?url=https%3A%2F%2Fdaoyuan.mayuworld.com%2Fworkshop%2Fapi%2Fhealthz&amp;label=Workshop&amp;up_message=online&amp;down_message=offline"></a>
  <a href="https://check-ip.mayuworld.com"><img alt="Check IP status" src="https://img.shields.io/website.svg?url=https%3A%2F%2Fcheck-ip.mayuworld.com%2F&amp;label=Check%20IP&amp;up_message=online&amp;down_message=offline"></a>
  <br>
  <a href="./docs/architecture/cloudflare-workers-builds-runtime.md"><img alt="Wiki, Workshop, Check IP and notifications on Cloudflare Workers" src="https://img.shields.io/badge/site-Cloudflare%20Workers-c2410c.svg?logo=cloudflare&amp;logoColor=white"></a>
  <a href="./apps/scripts/vercel.json"><img alt="Scripts test assets on Vercel" src="https://img.shields.io/badge/scripts-Vercel-111111.svg?logo=vercel&amp;logoColor=white"></a>
  <a href="./LICENSE"><img alt="Code license: AGPL-3.0-only" src="https://img.shields.io/badge/code-AGPL--3.0--only-2563eb.svg"></a>
  <a href="./docs/LICENSE"><img alt="Documentation license: CC BY 4.0" src="https://img.shields.io/badge/docs-CC%20BY%204.0-2563eb.svg"></a>
</p>

## Playing in Tavern

Look up characters and lore in the Wiki, or select a highlighted term in chat
to read its definition without leaving Tavern. The interface supports English
and Chinese. Game content stays in its original language.

[Preview your character card](https://daoyuan.mayuworld.com/workshop/configurations)
before installing mods with the Workshop plugin. Two mods can edit different
fields of the same Worldbook entry. If they set the same field to different
values, the conflict blocks installation.

<details>
<summary><strong>Tavern scripts and integrations</strong></summary>

- The [term widget](./docs/guides/tavern-term-widget.md) highlights names and terms in replies and opens the full Wiki entry.
- Third-party scripts can use the [Workshop API](./docs/guides/daoyuan-workshop-api.md) to open Workshop, read enabled entries and look up images.
- Check [host compatibility](./docs/architecture/compatibility.md) and the [release notes](./RELEASE-CHANGELOG.md) before updating the plugin.

</details>

## Publishing a mod

Sign in to the [Workshop](https://daoyuan.mayuworld.com/workshop) and open
**Creator Center**. Add Worldbook entries, images, regular expressions or
character scripts to a draft, then validate it and submit it for review.

```mermaid
flowchart LR
    submit([Submission]) --> review{Human review}
    submit -. Scripts .-> scan[Script analysis]
    scan -. Report .-> review
    review -->|Revise| draft[Edit draft]
    draft -->|Validate| submit
    review -->|Approve| publish[Sign .dymod]
    publish --> install([Verify and install])

    classDef advisory fill:#eff6ff,stroke:#3b82f6,color:#1e3a8a
    classDef delivery fill:#ecfdf5,stroke:#059669,color:#064e3b
    class scan advisory
    class publish,install delivery
```

Character scripts run in the player's client. [Script Review](./docs/compose/spec/workshop-script-security-review.md)
uses static analysis and an agent to flag potential data leaks or hidden behavior.
A reviewer decides whether to approve the submission. The client checks the
[signed manifest](./docs/architecture/workshop-dymod-format.md) against the downloaded files.

## For agents

Open a draft in **Creator Center** with a WebMCP-enabled browser. Call
`daoyuan.workshop.read_authoring_guide` to get the
[MOD authoring guide](https://daoyuan.mayuworld.com/workshop/authoring-guide.md).
It covers lore research, Worldbook entries, draft edits and validation.
Use the [MVU field reference](https://daoyuan.mayuworld.com/workshop/mvu-fields.md)
for character state.

> [!IMPORTANT]
> Permission to edit a draft does not include submitting it for review,
> publishing it or installing it in Tavern. Only take those actions when
> the user has authorized them.

<details>
<summary><strong>WebMCP tools, Wiki Markdown and CLI access</strong></summary>

Use the `daoyuan.wiki` tools `search` and `read` to check the original lore.
In the `daoyuan.workshop` namespace, use these tools in order:

1. `inspect_draft` lists entries and validation results.
2. `read_current_section` returns the content and revision needed by `update_current_section`. Preserve unrelated fields when saving.
3. Run `validate_draft`, then call `inspect_draft` again to check the results.

The editor exposes tools according to the current draft and your permissions.

For read-only Wiki research, start with [llms.txt](https://daoyuan.mayuworld.com/llms.txt)
or the [Markdown sitemap](https://daoyuan.mayuworld.com/sitemap.md).
Operators with a configured profile can also use the [Workshop CLI](./docs/operations/workshop-cli-authoring.md).

</details>

## Contributing

[Report bugs](https://github.com/1zumIQ/abyss-of-the-dao/issues) with the game
version, host and steps to reproduce. [Report security issues privately](./SECURITY.md).

Read the [contribution guide](./CONTRIBUTING.md) and open pull requests against
`dev-cf`. [GitHub Actions](./docs/operations/ci.md) checks the proposed merge.
[Agent-assisted PR review](./docs/automation/pr-review.md) follows changes through
affected callers and revisits findings when the code changes.

<details>
<summary><strong>Development and verification</strong></summary>

[![Node.js 24.24.0](https://img.shields.io/badge/Node.js-24.24.0-387c3b.svg?logo=nodedotjs&logoColor=white)](./package.json)
[![pnpm 11.29.1](https://img.shields.io/badge/pnpm-11.29.1-b45309.svg?logo=pnpm&logoColor=white)](./package.json)

- [Local setup](./docs/development/local-development.md) · [Cloud setup](./docs/operations/cloud-development.md)
- [Repository structure](./docs/architecture/project-structure.md) · [Data modeling](./docs/architecture/data-modeling.md)
- [Checks by change](./docs/development/verification.md#checks-by-change) · [Browser tests](./docs/development/verification.md#browser-tests)

</details>

<details>
<summary><strong>Deployments and client releases</strong></summary>

The Wiki and Workshop run on [Cloudflare Workers](./docs/operations/releases.md#worker-deployments).
Vercel hosts [Scripts test assets](./apps/scripts/vercel.json). A site deployment
leaves the client scripts unchanged. The [production manifest](https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/manifest.json)
lists the files and source commit for the latest [CDN release](./docs/operations/releases.md#scripts-cdn).

[Game versions](./docs/operations/maintenance.md) · [Release guide](./docs/operations/releases.md) · [Operations CLI](./docs/operations/releases.md#operations-cli)

</details>

## License

Source code is licensed under [AGPL-3.0-only](./LICENSE) and technical
documentation under [CC BY 4.0](./docs/LICENSE).
