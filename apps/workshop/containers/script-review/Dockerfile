# Script Review Sandbox: runs JS-X-Ray and webcrack over one submitted script per
# job, with internet access disabled at runtime. package.json and pnpm-lock.yaml
# pin the tools at the versions Script Review records (SCRIPT_REVIEW_TOOLS), and
# runner.ts is a copy of packages/script-review/src/sandbox/runner.ts; Workshop
# tests fail when either drifts. The same image hosts each attempt's Agent
# sandbox, whose review SDK brings its own tools: the commands and pnpm below are
# all it assumes of the image (the SDK's contract).
#
# Preview and Production deploy the published image that published.json pins by
# digest; a deployment never builds. After changing any file here, publish with
# `pnpm --filter @daoyuan/workshop sandbox-image:publish` and commit the pin.
FROM node:24.15.0-bookworm-slim@sha256:4e6b70dd6cbfc88c8157ba19aa3d9f9cce6ba4703576d55459e45efcbc9c5f5d

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git jq ripgrep \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/script-review
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable \
  && pnpm install --frozen-lockfile --prod \
  && pnpm store prune \
  && corepack disable \
  && npm install --global pnpm@11.6.0
COPY runner.ts ./

USER node
CMD ["sleep", "infinity"]
