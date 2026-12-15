import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExecucaoModal from './ExecucaoModal';
import { calcularStatusContrato, type Aditivo } from '../../lib/contratos';
import type { Contrato } from '../../types';

vi.mock('../../context/AppContext', () => ({ useApp: () => ({ pagamentos: [] }) }));
const uploadArquivoContrato = vi.fn();
vi.mock('../../lib/driveUploadService', () => ({ uploadArquivoContrato: (...a: unknown[]) => uploadArquivoContrato(...a) }));
const abrirLink = vi.fn();
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: (l: string) => abrirLink(l) }));

afterEach(() => {
  cleanup();
  uploadArquivoContrato.mockReset();
  abrirLink.mockReset();
});

const contrato = calcularStatusContrato({
  id: 'c1', pae: '2024/111', numero: '045/2025', objeto: 'Serviço', empresa: 'Beta', valorGlobal: 1000,
  saldoInicialFinanceiro: 1000, saldoAtualFinanceiro: 1000, inicioVigencia: '2025-01-01', fimVigencia: '2027-01-01',
} as Contrato);

const aditivo = (extra: Partial<Aditivo> = {}): Aditivo => ({
  id: 'ad1', contratoId: 'c1', tipo: 'PRAZO', numero: '1º', data: '2025-12-01', novaFimVigencia: '2027-01-01',
  registradoPorId: 'u1', registradoPorNome: 'Maria', ...extra,
});

function abrir(aditivos: Aditivo[], extras: Partial<React.ComponentProps<typeof ExecucaoModal>> = {}) {
  render(
    <ExecucaoModal
      contrato={contrato}
      execucoes={[]}
      ocorrencias={[]}
      aditivos={aditivos}
      comAditivos
      somenteAditivos
      onAddExecucao={() => {}}
      onFechar={() => {}}
      {...extras}
    />,
  );
}

const arquivo = () => new File(['x'], 'termo.pdf', { type: 'application/pdf' });

describe('ExecucaoModal — termo do aditivo de contrato', () => {
  it('aditivo com PDF mostra o link; sem PDF e sem permissão de anexar, nada aparece', () => {
    abrir([aditivo({ linkTermo: 'https://drive.example/t1' })]);
    fireEvent.click(screen.getByText('Termo aditivo (PDF)'));
    expect(abrirLink).toHaveBeenCalledWith('https://drive.example/t1');
    cleanup();
    abrir([aditivo()]);
    expect(screen.queryByText('Anexar o termo aditivo (PDF)', { selector: 'button.mt-2' })).toBeNull();
  });

  it('aditivo antigo sem PDF: anexa o termo e grava o vínculo', async () => {
    uploadArquivoContrato.mockResolvedValue('https://drive.example/novo');
    const onAnexarTermo = vi.fn().mockResolvedValue(undefined);
    abrir([aditivo()], { onAnexarTermo });
    const botoes = screen.getAllByText('Anexar o termo aditivo (PDF)');
    fireEvent.click(botoes[botoes.length - 1]);
    const entradas = document.querySelectorAll('input[type="file"]');
    fireEvent.change(entradas[entradas.length - 1], { target: { files: [arquivo()] } });
    await waitFor(() => expect(onAnexarTermo).toHaveBeenCalledWith('ad1', { linkTermo: 'https://drive.example/novo', arquivoTermoNome: 'termo.pdf' }));
  });

  it('aditivo novo: o PDF anexado vai junto no registro', async () => {
    uploadArquivoContrato.mockResolvedValue('https://drive.example/novo');
    const onAddAditivo = vi.fn().mockResolvedValue(undefined);
    abrir([], { onAddAditivo });
    fireEvent.change(screen.getByPlaceholderText(/1º Termo Aditivo/), { target: { value: '3º' } });
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2026-01-10' } });
    fireEvent.change(document.querySelector('input[inputmode="decimal"]')!, { target: { value: '500' } });
    const entradas = document.querySelectorAll('input[type="file"]');
    fireEvent.change(entradas[0], { target: { files: [arquivo()] } });
    await screen.findByText('termo.pdf');
    fireEvent.click(screen.getByText('Registrar Aditivo'));
    await waitFor(() => expect(onAddAditivo).toHaveBeenCalled());
    expect(onAddAditivo.mock.calls[0][0]).toMatchObject({ numero: '3º', linkTermo: 'https://drive.example/novo', arquivoTermoNome: 'termo.pdf' });
  });
});
