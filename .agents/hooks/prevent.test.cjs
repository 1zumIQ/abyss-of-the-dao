#!/usr/bin/env node

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const hookPath = path.join(__dirname, "prevent.cjs");

function runHook(command) {
  const result = spawnSync(process.execPath, [hookPath], {
    input: JSON.stringify({
      tool_name: "Bash",
      tool_input: {
        command
      }
    }),
    encoding: "utf8"
  });

  assert.equal(result.status, 0, result.stderr);
  return {
    stdout: result.stdout,
    parsed: result.stdout.trim() ? JSON.parse(result.stdout) : null
  };
}

function expectAllowShape(result) {
  assert.equal(result.stdout.trim(), "");
  assert.equal(result.parsed, null);
}

function expectDenyShape(result) {
  const output = result.parsed;
  assert.notEqual(output, null);
  assert.equal(typeof output.hookSpecificOutput?.permissionDecisionReason, "string");
  assert.equal(output.hookSpecificOutput?.hookEventName, "PreToolUse");
  assert.equal(output.hookSpecificOutput?.permissionDecision, "deny");
  assert.match(output.hookSpecificOutput.permissionDecisionReason, /pnpm/);
  assert.equal("decision" in output, false);
  assert.equal("reason" in output, false);
}

expectAllowShape(runHook("pnpm --version"));
expectDenyShape(runHook("npm install"));

const deniedCommands = [
  "cd apps/wiki\nnpm install",
  "pnpm lint && yarn add left-pad",
  "echo $(npx tsc --version)",
  "echo `bun --version`",
  "(cd apps/wiki; npm test)",
  "env CI=true npm test",
  "FOO=1 npm run build",
  "sudo npm install",
  "/usr/local/bin/npm install",
  "\"npm\" install",
  "if true; then\n  npm ci\nfi",
  "pnpm build \\\n  && npm publish",
  "bash -lc 'cd apps && npm install'",
  "eval 'npm install'"
];
for (const command of deniedCommands) {
  expectDenyShape(runHook(command));
}

const allowedCommands = [
  "pnpm install && pnpm exec tsc",
  "echo 'npm install' > notes.txt",
  "echo \"run npm install; then npx tsc\"",
  "grep -rn npm package.json",
  "git commit -F - <<'EOF'\nfix: stop using npm\n\nnpm install was replaced\nEOF\npnpm test",
  "cat <<'END-MSG' > notes.txt\nnpm install is forbidden\nEND-MSG",
  "constructor --version"
];
for (const command of allowedCommands) {
  expectAllowShape(runHook(command));
}

console.log("prevent hook output matches the current PreToolUse contract");
