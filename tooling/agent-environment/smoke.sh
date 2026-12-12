#!/usr/bin/env bash

set -Eeuo pipefail

# shellcheck source=tooling/agent-environment/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

case "${1:-}" in
  ''|--core|--cloud) full=false; set -- --cloud ;;
  --full) full=true; set -- --cloud --with-browsers ;;
  *) agent_fail "unknown smoke option: $1" ;;
esac

bash "$AGENT_ENV_ROOT/tooling/agent-environment/bootstrap.sh" "$@"

# shellcheck disable=SC2016
node -e '
  const fs = require("node:fs");
  const path = require("node:path");
  JSON.parse(fs.readFileSync(".claude/settings.json", "utf8"));
  for (const name of fs.readdirSync(".agents/skills")) {
    const link = path.join(".claude/skills", name);
    if (!fs.lstatSync(link).isSymbolicLink()) throw new Error(`Missing Claude skill link: ${name}`);
    if (!fs.existsSync(path.join(link, "SKILL.md"))) throw new Error(`Missing shared skill: ${name}`);
  }
'

agent_log 'verifying the Check IP Worker build'
agent_pnpm --filter @daoyuan/check-ip build

if [[ "$full" == true ]]; then
  agent_log 'running the Tavern transport suite in Chromium and WebKit'
  agent_pnpm --filter @daoyuan/tavern-runtime exec playwright test --config e2e/transport.config.ts
fi

agent_log 'cloud smoke test passed'
