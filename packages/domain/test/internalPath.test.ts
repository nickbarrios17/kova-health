import { describe, expect, it } from 'vitest';
import { internalPath } from '../src/internalPath.js';

describe('internalPath', () => {
  it('deja pasar páginas de esta web', () => {
    for (const p of ['/', '/comida', '/personas/abc?x=1#y', '/oauth/consent?authorization_id=abc-123']) expect(internalPath(p)).toBe(p);
  });
  it('nunca sale a otro sitio', () => {
    for (const p of ['//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', 'https://evil.example', 'javascript:alert(1)', '\\\\evil.example', 'comida', '', null, undefined]) {
      expect(internalPath(p)).toBe('/');
      expect(new URL(internalPath(p), 'https://kova.example').origin).toBe('https://kova.example');
    }
  });
});
