import { describe, expect, it } from 'vitest';
import { emailDoDocumento, mfValida, normalizarMf } from './matricula';

describe('matrícula no servidor', () => {
  it('normaliza como o cliente', () => {
    expect(normalizarMf('  5 123 456 ')).toBe('5123456');
    expect(normalizarMf('ABC 1')).toBe('abc1');
  });
  it('recusa ids que poderiam mudar o caminho da consulta', () => {
    expect(mfValida('5123456')).toBe(true);
    expect(mfValida('../usuarios')).toBe(false);
    expect(mfValida('a/b')).toBe(false);
    expect(mfValida('')).toBe(false);
    expect(mfValida('x'.repeat(41))).toBe(false);
  });
  it('lê o e-mail do documento do Firestore', () => {
    expect(emailDoDocumento({ fields: { email: { stringValue: 'a@b.com' } } })).toBe('a@b.com');
    expect(emailDoDocumento({ fields: {} })).toBeNull();
    expect(emailDoDocumento({ fields: { email: { stringValue: 'semarroba' } } })).toBeNull();
    expect(emailDoDocumento(null)).toBeNull();
  });
});
