import { describe, expect, it } from '@jest/globals';
import {
  allowedRecordOrigins,
  isAdmissibleDeclaredOrigin,
  TRUSTED_PRODUCT_ORIGINS,
} from './embed-origin-policy';

describe('embed origin policy', () => {
  describe('isAdmissibleDeclaredOrigin', () => {
    it('admits product, local, and staging hosts', () => {
      expect(isAdmissibleDeclaredOrigin('https://daoyuan.mayuworld.com')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('https://cdn.daoyuan.mayuworld.com')).toBe(true);
      expect(isAdmissibleDeclaredOrigin('https://fixture.mayuworld.com')).toBe(true);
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
    });

    it('rejects arbitrary attacker hosts', () => {
      expect(isAdmissibleDeclaredOrigin('https://evil.example')).toBe(false);
      expect(isAdmissibleDeclaredOrigin('https://evil.example/path')).toBe(false);
      expect(isAdmissibleDeclaredOrigin('data:text/html,x')).toBe(false);
    });
  });

  describe('allowedRecordOrigins', () => {
    it('always includes product origins and never admits hostile loader origin', () => {
      const origins = allowedRecordOrigins(
        'https://evil.example',
        'https://evil.example',
        'https://evil.example',
      );
      expect(origins.has('https://evil.example')).toBe(false);
      for (const product of TRUSTED_PRODUCT_ORIGINS) {
        expect(origins.has(product)).toBe(true);
      }
    });

    it('admits vercel daoyuan loader and rejects evil-daoyuan index origin', () => {
      const origins = allowedRecordOrigins(
        'https://daoyuan.vercel.app',
        'https://evil-daoyuan.vercel.app',
        'https://daoyuan-preview.vercel.app',
      );
      expect(origins.has('https://daoyuan.vercel.app')).toBe(true);
      expect(origins.has('https://daoyuan-preview.vercel.app')).toBe(true);
      expect(origins.has('https://evil-daoyuan.vercel.app')).toBe(false);
    });
  });
});
