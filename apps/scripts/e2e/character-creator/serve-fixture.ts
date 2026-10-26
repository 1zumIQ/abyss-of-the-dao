import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { spawn } from 'node:child_process';
import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { openingScenarioSchema, OPENING_TAVERN_PORT, OPENING_TAVERN_VERSION, prepareTavernFixture } from './fixture';

const dependencies = process.env.OPENING_TAVERN_NODE_MODULES;
if (!dependencies) throw new Error(`Set OPENING_TAVERN_NODE_MODULES to the matching SillyTavern ${OPENING_TAVERN_VERSION} node_modules.`);
const scenarioPath = process.env.OPENING_CREATOR_SCENARIO;
if (!scenarioPath) throw new Error('Set OPENING_CREATOR_SCENARIO to the scenario JSON file for this fixture.');
const scenario = openingScenarioSchema.parse(JSON.parse(await readFile(scenarioPath, 'utf8')));
const modelState: { requestLog?: string } = {};
const model = createServer(async (request, response) => {
  try {
    if (request.method === 'GET' && request.url === '/v1/models') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'opening-fixture', object: 'model', owned_by: 'isolated-e2e' }] })); return;
    }
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') { response.writeHead(404).end(); return; }
    const chunks: Buffer[] = []; let length = 0;
    for await (const chunk of request) {
      const bytes = Buffer.from(chunk); length += bytes.byteLength;
      if (length > 16 * 1024 * 1024) { response.writeHead(413).end(); return; }
      chunks.push(bytes);
    }
    const input = z.object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })), stream: z.boolean().optional() }).passthrough()
      .parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (modelState.requestLog) await appendFile(modelState.requestLog, `${JSON.stringify(input)}\n`);
    if (input.stream) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content: scenario.generatedFirstText }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    } else {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ id: 'opening-local-response', object: 'chat.completion', model: 'opening-fixture', created: 0,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: scenario.generatedFirstText } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    }
  } catch { response.writeHead(400).end('Invalid isolated model request'); }
});
await new Promise<void>((resolve, reject) => model.listen(0, '127.0.0.1', resolve).once('error', reject));
const modelPort = (model.address() as AddressInfo).port;
const fixture = await prepareTavernFixture(dependencies, `http://127.0.0.1:${modelPort}/v1`, scenario);
modelState.requestLog = path.join(fixture.root, 'model-requests.jsonl');
const child = spawn(process.execPath, ['server.js', '--configPath', fixture.config, '--dataRoot', fixture.data,
  '--port', String(OPENING_TAVERN_PORT), '--listen', 'false', '--browserLaunchEnabled', 'false'], { cwd: fixture.runtime, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout?.on('data', (chunk) => { process.stdout.write(chunk); });
child.stderr?.on('data', (chunk) => { process.stderr.write(chunk); });
console.log(JSON.stringify({ fixture: path.join(fixture.root, 'fixture.json'), url: fixture.url, modelUrl: fixture.modelUrl, pid: child.pid }));
const stop = () => { child.kill('SIGTERM'); model.close(); };
process.once('SIGINT', stop); process.once('SIGTERM', stop);
child.once('exit', (code) => { model.close(); process.exitCode = code ?? 1; });
