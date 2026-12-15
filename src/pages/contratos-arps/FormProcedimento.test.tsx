import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import FormProcedimento from './FormProcedimento';
import type { AbaContratos, RegistroFormData } from './abas';

vi.mock('../../lib/driveUploadService', () => ({ uploadArquivoContrato: vi.fn() }));

afterEach(cleanup);

function Pagina({ aba, inicial = {}, onMudou }: { aba: AbaContratos; inicial?: RegistroFormData; onMudou?: (d: RegistroFormData) => void }) {
  const [dados, setDados] = useState<RegistroFormData>(inicial);
  const mudar = (novos: RegistroFormData) => {
    setDados(novos);
    onMudou?.(novos);
  };
  return (
    <FormProcedimento
      abaAtiva={aba}
      formData={dados}
      setFormData={mudar}
      onInputChange={(e) => mudar({ ...dados, [e.target.name]: e.target.value })}
      processos={[]}
      pcas={[]}
      portarias={[]}
      aditivos={[]}
      onAditivo={() => {}}
    />
  );
}

describe.each(['adesoes', 'participe'] as const)('FormProcedimento — %s', (aba) => {
  it('tem os mesmos campos da ARP do Gerenciador: fornecedor, contato, PDF e aditivos', () => {
    render(<Pagina aba={aba} inicial={{ modalidade: aba === 'adesoes' ? 'Adesão a ARP' : 'Partícipe' }} />);
    expect(screen.getByLabelText('Razão social')).toBeTruthy();
    expect(screen.getByLabelText('CNPJ')).toBeTruthy();
    expect(screen.getByLabelText('E-mail')).toBeTruthy();
    expect(screen.getByLabelText('Telefone')).toBeTruthy();
    expect(screen.getByText('Anexar ARP')).toBeTruthy();
    expect(screen.getByText('Adicionar aditivo da ARP')).toBeTruthy();
  });

  it('o Nº da ARP também vira o número que aparece na lista', () => {
    const mudou = vi.fn();
    render(<Pagina aba={aba} inicial={{ modalidade: 'Adesão a ARP' }} onMudou={mudou} />);
    const campo = screen.getAllByRole('textbox').find((el) => (el as HTMLInputElement).name === 'documento_referencia')!;
    fireEvent.change(campo, { target: { value: '015/2025' } });
    expect(mudou).toHaveBeenLastCalledWith(expect.objectContaining({ documento_referencia: '015/2025', numero: '015/2025' }));
  });
});

describe('FormProcedimento — outras abas', () => {
  it('pregão sem registro de preços não ganha os campos de ARP', () => {
    render(<Pagina aba="pregoes" inicial={{ modalidade: 'Pregão Eletrônico' }} />);
    expect(screen.queryByLabelText('Razão social')).toBeNull();
    expect(screen.queryByText('Anexar ARP')).toBeNull();
    expect(screen.getByText('Fornecedor Homologado (CNPJ)')).toBeTruthy();
  });
});
