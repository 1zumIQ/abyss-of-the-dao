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
  "echo \"version: $(npm --version)\"",
  "echo `bun --version`",
  "(cd apps/wiki; npm test)",
  "env CI=true npm test",
  "FOO=1 npm run build",
  "command npx prettier .",
  "sudo -E npm install",
  "timeout 30 npm test",
  "/usr/local/bin/npm install",
  "\"npm\" install",
  "bash -lc 'cd apps && npm install'",
  "if true; then\n  npm ci\nfi",
  "pnpm build \\\n  && npm publish",
  "sudo -u root npm install",
  "sudo --user root npm install",
  "env -u FOO npm install",
  "exec -a package-manager npm install",
  "nice -n 10 npm test",
  "xargs -n 1 npm view < packages.txt",
  "sudo -- npm install",
  "cat <<EOF\n$(npm --version)\nEOF",
  "cat <<EOF\nversion `yarn --version`\nEOF",
  "2>/tmp/npm.log npm install",
  "> /tmp/log npm install",
  "&>/dev/null npm install",
  "2>&1 npm install",
  "<<< input npm install",
  "pnpm build 2>&1 && npm publish",
  "env -S 'npm --version'",
  "env --split-string 'npm --version'",
  "env -S'npm --version'",
  "env --split-string='npm --version'",
  "env -S 'FOO=1 npm' install",
  "/usr/bin/env -i -S 'npx tsc'",
  "cat <<EOF\n$(\nnpm --version\n)\nEOF",
  "cat <<EOF\n`\nyarn --version\n`\nEOF",
  "cat <<EOF\nversion: $(echo\n  $(bun --version))\nEOF",
  "bash <<'EOF'\nnpm install\nEOF",
  "sh -s -- --flag <<'EOF'\nnpx tsc\nEOF",
  "bash -e <<\\EOF\ncd apps\nyarn add x\nEOF",
  "cat <<'EOF' | bash\nnpm ci\nEOF",
  "sudo -u root bash <<'EOF'\nnpm install\nEOF",
  "eval 'npm install'",
  "eval \"cd apps; npx tsc\"",
  "builtin eval npm test",
  "bash -c \"bash -c 'bash -c \\\"bash -c npm\\\"'\"",
  "eval 'eval \"eval \\\"eval npm\\\"\"'"
];
for (const command of deniedCommands) {
  expectDenyShape(runHook(command));
}

const allowedCommands = [
  "pnpm install && pnpm exec tsc",
  "echo 'npm install' > notes.txt",
  "echo \"run npm install; then npx tsc\"",
  "grep -rn npm package.json",
  "echo $(date) npm",
  "# npm install\npnpm install",
  "git commit -F - <<'EOF'\nnpm install was replaced\nnpx is blocked\nEOF\npnpm test",
  "cat <<-EOF\n\tnpm ci\n\tEOF",
  "cat <<'EOF'\n$(npm --version)\nEOF",
  "cat <<\\EOF\n`npm --version`\nEOF",
  "cat <<EOF\nrun $(pnpm --version) not npm\nEOF",
  "pnpm test 2>&1 | tee test.log",
  "pnpm build > build.log 2>&1 &",
  "sudo -u npm pnpm install",
  "env -S 'pnpm --version'",
  "env -u npm pnpm test",
  "cat <<'EOF'\n$(\nnpm --version\n)\nEOF",
  "bash script.sh <<'EOF'\nnpm install\nEOF",
  "bash -- script.sh <<'EOF'\nnpm install\nEOF",
  "cat <<'EOF' > setup.sh\nnpm install\nEOF\nbash -n setup.sh",
  "cat <<'EOF' | grep npm\nnpm install\nEOF",
  "bash <<'EOF'\npnpm install\nEOF",
  "eval 'pnpm install'",
  "bash -c \"bash -c 'pnpm test'\"",
  "constructor --version"
];
for (const command of allowedCommands) {
  expectAllowShape(runHook(command));
}

console.log("prevent hook output matches the current PreToolUse contract");
