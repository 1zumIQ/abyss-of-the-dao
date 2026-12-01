// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  createEmbedRegionUnavailableMessage, decodeEmbedRegionUnavailableMessage,
  encodeEmbedRegionUnavailableMessage, renderEmbedRegionUnavailableHtml,
} from './regional-denial';

const channelId = 'channel-1234567890';
const frozenV1 = '{"schemaVersion":1,"data":{"source":"daoyuan-embed-unavailable","type":"region-unavailable","route":"applause","channelId":"channel-1234567890"}}';

describe('pre-ready regional denial', () => {
  it('reads frozen v1 and writes its envelope', () => {
    const envelope = JSON.parse(frozenV1);
    expect(decodeEmbedRegionUnavailableMessage(envelope)).toEqual(envelope.data);
    expect(encodeEmbedRegionUnavailableMessage(createEmbedRegionUnavailableMessage('applause', channelId))).toEqual(envelope);
    expect(decodeEmbedRegionUnavailableMessage({ ...envelope, schemaVersion: 2 })).toBeNull();
    expect(decodeEmbedRegionUnavailableMessage({ ...envelope, data: { ...envelope.data, channelId: undefined } })).toBeNull();
  });

  it.each(['applause', 'opening-presets', 'workshop-configurations', 'wiki-detail'] as const)(
    'authorizes the exact inline bytes and sends a decodable %s denial', (route) => {
      const { html, scriptSrcHash } = renderEmbedRegionUnavailableHtml({ route });
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const script = doc.scripts[0]!.textContent!;
      expect(scriptSrcHash).toBe('sha256-' + createHash('sha256').update(script).digest('base64'));
      const postMessage = vi.fn();
      runInNewContext(script, { window: { parent: { postMessage } }, document: doc, URLSearchParams, location: { hash: '#channel=' + channelId } });
      const expected = createEmbedRegionUnavailableMessage(route, route === 'applause' ? channelId : undefined);
      expect(postMessage).toHaveBeenCalledWith(encodeEmbedRegionUnavailableMessage(expected), '*');
    },
  );

  it.each(['', '#channel=short', '#channel=invalid%3Cscript%3E123456'])(
    'stays silent without a valid applause channel (%s)', (hash) => {
      const { html } = renderEmbedRegionUnavailableHtml({ route: 'applause', includeHashChannel: true });
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const postMessage = vi.fn();
      runInNewContext(doc.scripts[0]!.textContent!, { window: { parent: { postMessage } }, document: doc, URLSearchParams, location: { hash } });
      expect(postMessage).not.toHaveBeenCalled();
    },
  );
});
