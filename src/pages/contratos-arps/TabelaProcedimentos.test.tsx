import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TabelaProcedimentos from './TabelaProcedimentos';
import type { AditivoArp, ProcedimentoLicitatorio } from '../../types';

const abrirLink = vi.fn();
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: (l: string) => abrirLink(l) }));

afterEach(() => {
  cleanup();
  abrirLink.mockClear();
});

const ata: ProcedimentoLicitatorio = {
  id: 'a1',
  pae: '2024/299175',
  numero: '022/2025',
  modalidade: 'Gerenciador da ARP',
  objeto: 'Registro de preços de EPIs',
  fase: 'Pendente',
  dataPublicacao: '2025-04-06',
  previsaoAbertura: '',
  vigenciaArp: '2026-04-06',
  fornecedor: '03.928.511/0001-66',
  fornecedorNome: 'Alfa Equipamentos Ltda',
  fornecedorEmail: 'contato@alfa.com.br',
  fornecedorTelefone: '(91) 3000-0000',
  linkArp: 'https://drive.example/arp',
};

const aditivo = (extra: Partial<AditivoArp> = {}): AditivoArp => ({
  id: 'ad1',
  procedimentoId: 'a1',
  numero: '1º',
  data: '2026-03-01',
  novaFimVigencia: '2027-04-06',
  registradoPorId: 'u1',
  registradoPorNome: 'Maria',
  ...extra,
});

function abrir(aditivos: AditivoArp[] = [], procedimento: ProcedimentoLicitatorio = ata, podeEditar = false) {
  render(
    <MemoryRouter>
      <TabelaProcedimentos dados={[procedimento]} getPcaTitleByProcesso={() => null} podeEditar={podeEditar} onEditar={() => {}} aditivosArp={aditivos} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText(/Gerenciador da ARP 022\/2025/));
}

describe('TabelaProcedimentos — detalhes da ata', () => {
  it('o título é "Detalhes da ARP" para ata e "Detalhes do Procedimento" para os demais', () => {
    abrir();
    expect(screen.getByText('Detalhes da ARP')).toBeTruthy();
    expect(screen.queryByText('Detalhes do Procedimento')).toBeNull();
    cleanup();
    render(
      <MemoryRouter>
        <TabelaProcedimentos
          dados={[{ ...ata, id: 'p1', numero: '010/2025', modalidade: 'Pregão Eletrônico', registroPrecos: false, vigenciaArp: undefined }]}
          getPcaTitleByProcesso={() => null}
          podeEditar={false}
          onEditar={() => {}}
          aditivosArp={[]}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText(/Pregão Eletrônico 010\/2025/));
    expect(screen.getByText('Detalhes do Procedimento')).toBeTruthy();
  });

  it('o fornecedor aparece num bloco só: razão social, CNPJ e contato', () => {
    abrir();
    expect(screen.getAllByText('Fornecedor')).toHaveLength(1);
    expect(screen.getByText('Alfa Equipamentos Ltda')).toBeTruthy();
    expect(screen.getByText('CNPJ 03.928.511/0001-66')).toBeTruthy();
    expect(screen.getByText('contato@alfa.com.br')).toBeTruthy();
    expect(screen.getByText('(91) 3000-0000')).toBeTruthy();
  });

  it('sem aditivo: mostra o fim da vigência da ata, sem aviso de aditivo', () => {
    abrir();
    expect(screen.getAllByText('06/04/2026').length).toBeGreaterThan(0);
    expect(screen.queryByText('já com aditivo')).toBeNull();
  });

  it('com aditivo: mostra o fim da vigência já prorrogada', () => {
    abrir([aditivo()]);
    expect(screen.getAllByText('06/04/2027').length).toBeGreaterThan(0);
    expect(screen.queryByText('06/04/2026')).toBeNull();
    expect(screen.getByText('já com aditivo')).toBeTruthy();
  });

  it('botão da ARP em PDF abre o link; sem link, não aparece', () => {
    abrir();
    fireEvent.click(screen.getByText('ARP (PDF)'));
    expect(abrirLink).toHaveBeenCalledWith('https://drive.example/arp');
    cleanup();
    abrir([], { ...ata, linkArp: undefined });
    expect(screen.queryByText('ARP (PDF)')).toBeNull();
  });

  it('botão do termo aditivo só aparece para aditivo com PDF', () => {
    abrir([aditivo({ linkTermo: 'https://drive.example/termo1' }), aditivo({ id: 'ad2', numero: '2º', data: '2026-09-01' })]);
    fireEvent.click(screen.getByText('Termo aditivo nº 1º (PDF)'));
    expect(abrirLink).toHaveBeenCalledWith('https://drive.example/termo1');
    expect(screen.queryByText('Termo aditivo nº 2º (PDF)')).toBeNull();
  });

  it('dados do fornecedor ausentes não deixam campos vazios na tela', () => {
    abrir([], { ...ata, fornecedor: undefined, fornecedorNome: undefined, fornecedorEmail: undefined, fornecedorTelefone: undefined });
    expect(screen.queryByText('Fornecedor')).toBeNull();
    expect(screen.queryByText(/CNPJ/)).toBeNull();
  });

  it('quem edita vê "Editar ARP" e não vê mais o botão "Aditivos"', () => {
    abrir([], ata, true);
    expect(screen.getByText('Editar ARP')).toBeTruthy();
    expect(screen.queryByText('Editar Procedimento')).toBeNull();
    expect(screen.queryByText('Aditivos')).toBeNull();
  });

  it('a etiqueta da ata mostra a situação pela vigência, e não mais "Pendente"', () => {
    const emDias = (n: number) => {
      const d = new Date();
      d.setDate(d.getDate() + n);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    abrir([], { ...ata, vigenciaArp: emDias(45) });
    expect(screen.getByText('Vence em 45 dias')).toBeTruthy();
    expect(screen.queryByText('Pendente')).toBeNull();
    cleanup();
    abrir([], { ...ata, vigenciaArp: emDias(400) });
    expect(screen.getByText('Vigente')).toBeTruthy();
    cleanup();
    abrir([aditivo({ novaFimVigencia: emDias(20) })], { ...ata, vigenciaArp: emDias(-10) });
    expect(screen.getByText('Vence em 20 dias')).toBeTruthy();
  });

  it('procedimento que não é ata mantém a fase na etiqueta', () => {
    render(
      <MemoryRouter>
        <TabelaProcedimentos
          dados={[{ ...ata, id: 'p1', numero: '010/2025', modalidade: 'Pregão Eletrônico', registroPrecos: false, fase: 'Em Andamento' }]}
          getPcaTitleByProcesso={() => null}
          podeEditar={false}
          onEditar={() => {}}
          aditivosArp={[]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Em Andamento')).toBeTruthy();
  });

  it('no cronograma da linha, a ata mostra a vigência (com aditivo) no lugar da abertura', () => {
    render(
      <MemoryRouter>
        <TabelaProcedimentos dados={[ata]} getPcaTitleByProcesso={() => null} podeEditar={false} onEditar={() => {}} aditivosArp={[aditivo()]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Vigência:')).toBeTruthy();
    expect(screen.getByText('06/04/2027')).toBeTruthy();
    expect(screen.getByText('(com aditivo)')).toBeTruthy();
    expect(screen.queryByText('Abertura:')).toBeNull();
  });

  it('ata sem vigência informada diz "não informada"', () => {
    render(
      <MemoryRouter>
        <TabelaProcedimentos dados={[{ ...ata, vigenciaArp: undefined }]} getPcaTitleByProcesso={() => null} podeEditar={false} onEditar={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.getByText('não informada')).toBeTruthy();
  });

  it('procedimento que não é ata continua mostrando a abertura', () => {
    render(
      <MemoryRouter>
        <TabelaProcedimentos
          dados={[{ ...ata, id: 'p9', modalidade: 'Pregão Eletrônico', registroPrecos: false, previsaoAbertura: '2026-08-10' }]}
          getPcaTitleByProcesso={() => null}
          podeEditar={false}
          onEditar={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Abertura:')).toBeTruthy();
    expect(screen.getByText('10/08/2026')).toBeTruthy();
    expect(screen.queryByText('Vigência:')).toBeNull();
  });
});
