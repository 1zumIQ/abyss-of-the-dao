import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function harnessDocument(): Document {
  return new DOMParser().parseFromString(
    readFileSync('public/scripts/streaming-perf-harness.html', 'utf8'),
    'text/html',
  );
}

describe('streaming perf harness fixture', () => {
  it('exposes ST-like chat root and perf control surface', () => {
    const document = harnessDocument();

    expect(document.querySelector('#chat')).not.toBeNull();
    expect(document.querySelector('[data-perf-chat]')).not.toBeNull();
    expect(document.querySelector('[data-perf-status]')).not.toBeNull();
    expect(document.querySelector('[data-perf-run]')).not.toBeNull();
    expect(document.querySelector('[data-perf-reset]')).not.toBeNull();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
  });

  it('documents STREAM_TOKEN_RECEIVED-before-DOM-write ordering and metrics export schema', () => {
    const source = readFileSync('public/scripts/streaming-perf-harness.html', 'utf8');

    expect(source).toContain('STREAM_TOKEN_RECEIVED');
    expect(source).toContain('GENERATION_ENDED');
    expect(source).toContain('__daoyuanStreamingPerf__');
    expect(source).toContain('text_segment');
    expect(source).toContain("new Intl.Segmenter('en-US'");
    expect(source).toContain('`<p>${paragraph.replace');
    expect(source).toContain('SillyTavern stream fade in');
    expect(source).toContain('#chat .mes[mesid=');
    expect(source).toContain('mes_text');
    expect(source).toContain('PerformanceObserver');
    expect(source).toContain('tokenListenerTotalMs');
    expect(source).toContain('postWriteCommitTotalMs');
    expect(source).toContain('framePacingTotalMs');
    expect(source).toContain('measuredPipelineTotalMs');
    expect(source).toContain('hostDomWriteMs');
    expect(source).toContain('MessageChannel');
    expect(source).toContain('daoTermAddsDuringStream');
    expect(source).toContain('historicalInstall');
    expect(source).toContain('duringStream');
    expect(source).toContain('postStream');
    expect(source).toContain('longTaskObserveSupported');
    expect(source).toContain('SillyTavern');
    expect(source).toContain('streamingProcessor');
    // Idle sentinel must be undefined (not -1) so binding resolver does not treat -1 as live.
    expect(source).toMatch(/let activeStreamingMessageId = undefined/);
    expect(source).toContain('activeStreamingMessageId = undefined');
    expect(source).not.toMatch(/activeStreamingMessageId = -1/);
    // Failed streams must clear the id in finally (not only on happy-path GENERATION_ENDED).
    const finallyIndex = source.indexOf('} finally {');
    const finallyClearIndex = source.indexOf('activeStreamingMessageId = undefined', finallyIndex);
    expect(finallyIndex).toBeGreaterThan(-1);
    expect(finallyClearIndex).toBeGreaterThan(finallyIndex);
    expect(source).toContain('uninstall');
    expect(source).toContain('mutationPhase = \'stream\'');
    // Token event must be emitted before mes_text rewrite in streamMessage.
    const tokenEmitIndex = source.indexOf('await emit(tavern_events.STREAM_TOKEN_RECEIVED');
    const rewriteIndex = source.indexOf('mesText.innerHTML = formatted');
    expect(tokenEmitIndex).toBeGreaterThan(-1);
    expect(rewriteIndex).toBeGreaterThan(tokenEmitIndex);
    // Stream mutation phase starts immediately before streamMessage and ends after.
    const phaseStreamIndex = source.indexOf("mutationPhase = 'stream'");
    const streamMessageCallIndex = source.indexOf('await streamMessage(');
    const phasePostIndex = source.indexOf("mutationPhase = 'postStream'");
    expect(phaseStreamIndex).toBeGreaterThan(-1);
    expect(streamMessageCallIndex).toBeGreaterThan(phaseStreamIndex);
    expect(phasePostIndex).toBeGreaterThan(streamMessageCallIndex);
  });
});
