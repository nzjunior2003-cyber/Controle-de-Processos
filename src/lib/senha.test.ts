import { describe, expect, it } from 'vitest';
import { validarSenhaNova } from './senha';

describe('validarSenhaNova', () => {
  it('recusa senha curta', () => expect(validarSenhaNova('abc123')).toMatch(/8 caracteres/));
  it('recusa só números ou só letras', () => {
    expect(validarSenhaNova('12345678')).toMatch(/letras e números/);
    expect(validarSenhaNova('abcdefgh')).toMatch(/letras e números/);
  });
  it('aceita 8+ com letra e número', () => expect(validarSenhaNova('abcd1234')).toBeNull());
});
