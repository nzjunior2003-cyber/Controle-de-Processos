import { describe, expect, it } from 'vitest';
import { acharSetor, grafiaDaUnidade, idSetorPersonalizado, idUnidadeDemandante, juntarUnidades, normalizarChave, parseSetor, rotuloSetor } from './cadastroLivre';

const setores = [
  { sigla: 'DEM', nome: 'Demandante' },
  { sigla: 'DF/FEBOM', nome: 'Diretoria de Finanças / FEBOM' },
  { sigla: 'SEPLAD', nome: 'Secretaria de Planejamento e Admnistração' },
];

describe('normalizarChave', () => {
  it('ignora acento, maiúscula, espaço e pontuação', () => {
    expect(normalizarChave('D.T.I.C.')).toBe('dtic');
    expect(normalizarChave(' Seção  de Apoio ')).toBe('secaodeapoio');
    expect(normalizarChave('COP/GMAF')).toBe('copgmaf');
  });
});

describe('setor do usuário', () => {
  it('separa "SIGLA - Nome"; sem separador, o texto vale para os dois', () => {
    expect(parseSetor('GTAF - Grupo de Trabalho')).toEqual({ sigla: 'GTAF', nome: 'Grupo de Trabalho' });
    expect(parseSetor('  Novo   Setor ')).toEqual({ sigla: 'Novo Setor', nome: 'Novo Setor' });
    expect(parseSetor('A-B')).toEqual({ sigla: 'A-B', nome: 'A-B' });
  });
  it('rótulo: "SIGLA - Nome" ou só o nome quando iguais', () => {
    expect(rotuloSetor({ sigla: 'DEM', nome: 'Demandante' })).toBe('DEM - Demandante');
    expect(rotuloSetor({ sigla: 'Novo', nome: 'Novo' })).toBe('Novo');
  });
  it('reconhece setor existente pelo rótulo, pela sigla ou pelo nome, sem diferenciar maiúscula/acento', () => {
    expect(acharSetor('DEM - Demandante', setores)?.sigla).toBe('DEM');
    expect(acharSetor('seplad', setores)?.sigla).toBe('SEPLAD');
    expect(acharSetor('demandante', setores)?.sigla).toBe('DEM');
    expect(acharSetor('DF/FEBOM', setores)?.nome).toMatch(/Finanças/);
    expect(acharSetor('Setor Inexistente', setores)).toBeUndefined();
    expect(acharSetor('   ', setores)).toBeUndefined();
  });
  it('id do setor novo: p_ + sigla normalizada; muito curto não vale', () => {
    expect(idSetorPersonalizado('CPCI')).toBe('p_cpci');
    expect(idSetorPersonalizado('Seção de Apoio')).toBe('p_secaodeapoio');
    expect(idSetorPersonalizado('A')).toBeNull();
    expect(idSetorPersonalizado('x'.repeat(80))!.length).toBeLessThanOrEqual(40);
  });
});

describe('unidade demandante', () => {
  it('junta as fontes sem repetir; a primeira grafia vence', () => {
    expect(juntarUnidades(['DTIC', 'AJG'], ['dtic', 'Nova Unidade', undefined, ''], [null, 'AJG '])).toEqual(['AJG', 'DTIC', 'Nova Unidade']);
  });
  it('usa a grafia que já existe', () => {
    expect(grafiaDaUnidade('dtic', ['AJG', 'DTIC'])).toBe('DTIC');
    expect(grafiaDaUnidade('  Nova   Unidade ', ['AJG'])).toBe('Nova Unidade');
  });
  it('id da unidade nova', () => {
    expect(idUnidadeDemandante('COP/GMAF')).toBe('copgmaf');
    expect(idUnidadeDemandante('...')).toBeNull();
  });
});
