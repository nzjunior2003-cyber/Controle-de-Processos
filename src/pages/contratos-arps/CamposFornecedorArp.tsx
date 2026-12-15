import React from 'react';
import type { RegistroFormData } from './abas';

const CLASSE_INPUT =
  'mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-red-500 focus:border-red-500 sm:text-sm';
const CLASSE_ROTULO = 'block text-sm font-medium text-gray-700';

interface Props {
  formData: RegistroFormData;
  onInputChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;
  /** Prefixo dos ids dos campos (vários formulários podem existir na mesma página). */
  prefixo: string;
}

/** Dados do fornecedor da ARP (razão social, CNPJ e contato): os mesmos campos em Gerenciador, Adesões e Partícipes. */
export default function CamposFornecedorArp({ formData, onInputChange, prefixo }: Props) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <label className={CLASSE_ROTULO} htmlFor={`${prefixo}-forn-nome`}>Razão social</label>
        <input id={`${prefixo}-forn-nome`} type="text" name="fornecedorNome" value={formData.fornecedorNome || ''} onChange={onInputChange} className={CLASSE_INPUT} />
      </div>
      <div>
        <label className={CLASSE_ROTULO} htmlFor={`${prefixo}-forn-cnpj`}>CNPJ</label>
        <input id={`${prefixo}-forn-cnpj`} type="text" name="fornecedor" value={formData.fornecedor || ''} onChange={onInputChange} className={CLASSE_INPUT} placeholder="00.000.000/0000-00" />
      </div>
      <div>
        <label className={CLASSE_ROTULO} htmlFor={`${prefixo}-forn-email`}>E-mail</label>
        <input id={`${prefixo}-forn-email`} type="email" name="fornecedorEmail" value={formData.fornecedorEmail || ''} onChange={onInputChange} className={CLASSE_INPUT} />
      </div>
      <div>
        <label className={CLASSE_ROTULO} htmlFor={`${prefixo}-forn-tel`}>Telefone</label>
        <input id={`${prefixo}-forn-tel`} type="text" name="fornecedorTelefone" value={formData.fornecedorTelefone || ''} onChange={onInputChange} className={CLASSE_INPUT} />
      </div>
    </div>
  );
}
