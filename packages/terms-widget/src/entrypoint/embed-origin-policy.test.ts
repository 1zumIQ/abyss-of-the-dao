// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  isAdmissibleDeclaredOrigin,
  resolveTrustedEmbedOrigins,
  runtimeTrustedEmbedOrigins,
  TRUSTED_PRODUCT_ORIGINS,
} from './embed-origin-policy';

describe('embed origin policy', () => {
  describe('isAdmissibleDeclaredOrigin', () => {
    it('admits product, local, and staging hosts', () => {
      expect(isAdmissibleDeclaredOrigin('https://daoyuan.mayuworld.com')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('https://cdn.daoyuan.mayuworld.com')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('https://preview.mayuworld.com')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('https://preview.daoyuan.example.com')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('http://127.0.0.1:3000')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('http://localhost:3000')).toBe(true);
    });

    it('admits Vercel project labels daoyuan and daoyuan-*', () => {
      expect(isAdmissibleDeclaredOrigin('https://daoyuan.vercel.app')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('https://daoyuan-preview.vercel.app')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('https://daoyuan-git-main-team.vercel.app')).toBe(true);
    });

    it('rejects Vercel hosts that only substring-match daoyuan', () => {
      expect(isAdmissibleDeclaredOrigin('https://evil-daoyuan.vercel.app')).toBe(false);
      expect(isAdmissibleDeclaredOrigin('https://notdaoyuan.vercel.app')).toBe(false);
      expect(isAdmissibleDeclaredOrigin('https://daoyuanevil.vercel.app')).toBe(false);
      expect(isAdmissibleDeclaredOrigin(
        'https://abyss-of-the-nzbs5rfx3-mayuworld.vercel.app',
      )).toBe(false);
    });

    it('rejects arbitrary attacker hosts', () => {
      expect(isAdmissibleDeclaredOrigin('https://evil.example')).toBe(false);
      expect(isAdmissibleDeclaredOrigin('https://evil.example/path')).toBe(false);
      expect(isAdmissibleDeclaredOrigin('data:text/html,x')).toBe(false);
    });
  });

  describe('runtimeTrustedEmbedOrigins', () => {
    it('trusts the actual runtime origin without guessing its deployment slug', () => {
      const previewOrigin = 'https://abyss-of-the-nzbs5rfx3-mayuworld.vercel.app';
      const origins = runtimeTrustedEmbedOrigins(previewOrigin);

      expect(origins.has(previewOrigin)).toBe(true);
      expect(origins.has('https://evil.example')).toBe(false);
      for (const product of TRUSTED_PRODUCT_ORIGINS) {
        expect(origins.has(product)).toBe(true);
      }
    });
  });

  describe('resolveTrustedEmbedOrigins', () => {
    it('keeps the exact preview origin trusted through install resolution', () => {
      const previewOrigin = 'https://abyss-of-the-nzbs5rfx3-mayuworld.vercel.app';
      const origins = resolveTrustedEmbedOrigins({
        runtimeOrigin: previewOrigin,
        installationOrigin: previewOrigin,
        canonicalOrigin: 'https://daoyuan.mayuworld.com',
        appOrigin: previewOrigin,
        assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      });

      expect(origins.has(previewOrigin)).toBe(true);
    });

    it('does not let an untrusted index or install override mint embed trust', () => {
      const origins = resolveTrustedEmbedOrigins({
        runtimeOrigin: 'https://cdn.daoyuan.mayuworld.com',
        installationOrigin: 'https://evil.example',
        canonicalOrigin: 'https://evil.example',
        appOrigin: 'https://evil.example',
      });

      expect(origins.has('https://evil.example')).toBe(false);
      for (const product of TRUSTED_PRODUCT_ORIGINS) {
        expect(origins.has(product)).toBe(true);
      }
    });
  });
});
