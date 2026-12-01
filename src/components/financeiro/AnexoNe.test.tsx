import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const upload = vi.fn();
vi.mock('../../lib/driveUploadService', () => ({ uploadArquivoContrato: (...a: unknown[]) => upload(...a) }));
vi.mock('../../lib/linksSeguros', () => ({ abrirLink: vi.fn() }));

import AnexoNe from './AnexoNe';

afterEach(() => { cleanup(); upload.mockReset(); });
const arquivo = (nome = 'ne.pdf', tamanho = 10) => {
  const f = new File(['x'], nome, { type: 'application/pdf' });
  Object.defineProperty(f, 'size', { value: tamanho });
  return f;
};

describe('AnexoNe', () => {
  it('envia o arquivo para a pasta do contrato e devolve o link e o nome', async () => {
    upload.mockResolvedValue('/api/drive/arquivo/abc1234567');
    const onEnviado = vi.fn();
    render(<AnexoNe pasta="Empenhos 133-2024" onEnviado={onEnviado} />);
    fireEvent.change(screen.getByLabelText('Anexo da NE'), { target: { files: [arquivo()] } });
    await waitFor(() => expect(onEnviado).toHaveBeenCalledWith('/api/drive/arquivo/abc1234567', 'ne.pdf'));
    expect(upload.mock.calls[0][0]).toBe('Empenhos 133-2024');
  });
  it('mostra o anexo atual e deixa trocar', () => {
    render(<AnexoNe pasta="p" link="/api/drive/arquivo/xyz" nome="ne73.pdf" onEnviado={vi.fn()} />);
    expect(screen.getByText('ne73.pdf')).toBeTruthy();
    expect(screen.getByText('Trocar anexo')).toBeTruthy();
  });
  it('recusa arquivo acima de 50 MB sem enviar', async () => {
    render(<AnexoNe pasta="p" onEnviado={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Anexo da NE'), { target: { files: [arquivo('grande.pdf', 51 * 1024 * 1024)] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/muito grande/);
    expect(upload).not.toHaveBeenCalled();
  });
  it('mostra o erro do envio', async () => {
    upload.mockRejectedValue(new Error('Tipo de arquivo não permitido'));
    render(<AnexoNe pasta="p" onEnviado={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Anexo da NE'), { target: { files: [arquivo()] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/não permitido/);
  });
  it('somente leitura: sem botão de enviar', () => {
    render(<AnexoNe pasta="p" link="/api/drive/arquivo/xyz" nome="a.pdf" onEnviado={vi.fn()} desabilitado />);
    expect(screen.queryByLabelText('Anexo da NE')).toBeNull();
  });
});
