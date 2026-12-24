# Abyss of the Dao

Abyss of the Dao is an open-source lore wiki, mod workshop and set of client
scripts for SillyTavern and compatible Tavern hosts.

Look up a character in the [Wiki](https://daoyuan.mayuworld.com), then browse
the [Workshop](https://daoyuan.mayuworld.com/workshop) for community mods.
The interface is available in English and Chinese. Lore stays in its original
language.

## Using mods in Tavern

[Preview your character card](https://daoyuan.mayuworld.com/workshop/configurations)
to see how mods interact before you install them. Two mods can edit different
fields of the same Worldbook entry. If they set the same field to different
values, the conflict blocks installation.

In Tavern, the Workshop plugin installs mods and the term widget shows
definitions for names and terms in chat. These [client scripts](./apps/scripts)
ship separately from the website. Check the [release notes](./RELEASE-CHANGELOG.md)
to see when you need to update the plugin.

## Publishing a mod

Sign in to the [Workshop](https://daoyuan.mayuworld.com/workshop) and open
**Creator Center** to start a draft.
Add Worldbook entries, images, regular expressions or character scripts,
then validate the draft and submit it for review. See the
[authoring guide](./apps/workshop/public/workshop/authoring-guide.md) and
[MVU field reference](./apps/workshop/public/workshop/mvu-fields.md).

Character scripts run JavaScript in the player's client.
[Script Review](./docs/compose/spec/workshop-script-security-review.md) uses
static analysis and an agent to flag potential data leaks or hidden behavior
for human review. Workshop signs each published
[`.dymod` manifest](./docs/architecture/workshop-dymod-format.md) so the client
can verify the files it receives.

## Contributing

[Report bugs](https://github.com/1zumIQ/abyss-of-the-dao/issues) with the game
version, host and steps to reproduce. [Report security issues privately](./SECURITY.md).

For code changes, follow the [local setup](./docs/development/local-development.md)
and [contribution guide](./CONTRIBUTING.md). Open pull requests against `dev-cf`.
[GitHub Actions](./docs/operations/ci.md) checks the proposed merge.
[Agent-assisted PR review](./docs/automation/pr-review.md) covers affected
callers and revisits findings when the code changes.

The Wiki and Workshop run on Cloudflare Workers. Vercel hosts Scripts test
assets. A [separate CDN release](./docs/operations/releases.md#scripts-cdn)
publishes the client scripts. The [production manifest](https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/manifest.json)
lists the files and their source commit.

[Documentation](./docs/README.md) · [Compatibility](./docs/architecture/compatibility.md) ·
[Release guide](./docs/operations/releases.md)

## License

Source code is licensed under [AGPL-3.0-only](./LICENSE) and technical
documentation under [CC BY 4.0](./docs/LICENSE).
