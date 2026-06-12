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
  assert.ok(output.hookSpecificOutput.permissionDecisionReason.includes("Please use 'pnpm' instead."));
  assert.equal("decision" in output, false);
  assert.equal("reason" in output, false);
}

expectAllowShape(runHook("pnpm --version"));
expectDenyShape(runHook("npm install"));

console.log("prevent hook output matches the current PreToolUse contract");
