import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod';
import { fixturePort, loadFixtureManifest } from './fixture';

/**
 * The host process of one prepared fixture, started detached by
 * `daoyuan tavern fixture create|start`: the model stub on the fixture's
 * recorded loopback port, then Tavern on its own port over its data root.
 */
const [manifestPath] = process.argv.slice(2);
if (!manifestPath) throw new Error('Usage: serve-fixture.ts <isolated fixture.json>');
const fixture = await loadFixtureManifest(manifestPath);
const scenario = fixture.scenario;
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
    const input = z.object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })), stream: z.boolean().optional(),
      tools: z.array(z.object({ function: z.object({ name: z.string(),
        parameters: z.object({ properties: z.record(z.string(), z.unknown()) }) }) })).optional() }).passthrough()
      .parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (modelState.requestLog) await appendFile(modelState.requestLog, `${JSON.stringify(input)}\n`);
    if (input.stream) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      const event = (delta: object, finish_reason: string | null = null) =>
        `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
      const tool = input.tools?.[0]?.function;
      if (tool) {
        // Like a model told to answer through a tool: the story is the first argument and content stays empty.
        const call = JSON.stringify({ [Object.keys(tool.parameters.properties)[0]!]: scenario.generatedFirstText });
        response.write(event({ role: 'assistant', content: null, tool_calls: [{ index: 0, id: 'opening-call', type: 'function', function: { name: tool.name, arguments: '' } }] }));
        for (let start = 0; start < call.length; start += 40) {
          response.write(event({ tool_calls: [{ index: 0, function: { arguments: call.slice(start, start + 40) } }] }));
        }
        response.end(`${event({}, 'tool_calls')}data: [DONE]\n\n`);
        return;
      }
      response.end(`${event({ role: 'assistant', content: scenario.generatedFirstText })}${event({}, 'stop')}data: [DONE]\n\n`);
    } else {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ id: 'opening-local-response', object: 'chat.completion', model: 'opening-fixture', created: 0,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: scenario.generatedFirstText } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    }
  } catch { response.writeHead(400).end('Invalid isolated model request'); }
});
const modelPort = Number(new URL(fixture.modelUrl).port);
await new Promise<void>((resolve, reject) => model.listen(modelPort, '127.0.0.1', resolve).once('error', reject));
modelState.requestLog = path.join(fixture.root, 'model-requests.jsonl');
const child = spawn(process.execPath, ['server.js', '--configPath', fixture.config, '--dataRoot', fixture.data,
  '--port', String(fixturePort(fixture)), '--listen', 'false', '--browserLaunchEnabled', 'false'], { cwd: fixture.runtime, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout?.on('data', (chunk) => { process.stdout.write(chunk); });
child.stderr?.on('data', (chunk) => { process.stderr.write(chunk); });
console.log(JSON.stringify({ fixture: path.join(fixture.root, 'fixture.json'), url: fixture.url, modelUrl: fixture.modelUrl, pid: child.pid }));
// The host leads its own process group; a stop signal to the group reaches Tavern too.
const stop = () => { child.kill('SIGTERM'); model.close(); };
process.once('SIGINT', stop); process.once('SIGTERM', stop);
child.once('exit', (code) => { model.close(); process.exitCode = code ?? 1; });
