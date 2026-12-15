import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileText, Pencil } from 'lucide-react';
import { format } from 'date-fns';
import type { Contrato, ProcedimentoLicitatorio } from '../../types';
import { formatarMoeda, type Aditivo } from '../../lib/contratos';
import { abrirLink } from '../../lib/linksSeguros';
import { situacaoVigenciaArp, type TomSituacaoArp } from '../../lib/arp';

const formatarData = (valor?: string) => {
  if (!valor) return '-';
  const data = new Date(valor.length === 10 ? `${valor}T12:00:00` : valor);
  return Number.isNaN(data.getTime()) ? '-' : format(data, 'dd/MM/yyyy');
};

const CLASSE_SITUACAO: Record<TomSituacaoArp, string> = {
  verde: 'bg-emerald-100 text-emerald-800',
  amarelo: 'bg-amber-100 text-amber-800',
  laranja: 'bg-orange-100 text-orange-800',
  vermelho: 'bg-red-100 text-red-800',
  cinza: 'bg-gray-100 text-gray-700',
};

export default function TabelaContratos({
  dados,
  onEditar,
  procedimentos = [],
  aditivos = [],
}: {
  dados: Contrato[];
  /** Abre o "Editar Contrato" (onde ficam aditivos, troca de fiscais e apostilamentos). */
  onEditar?: (contrato: Contrato) => void;
  /** Pra mostrar a ata de origem (ARP/adesão/partícipe) de cada contrato. */
  procedimentos?: ProcedimentoLicitatorio[];
  /** Aditivos de todos os contratos: dão o "já com aditivo" e os PDFs dos termos. */
  aditivos?: Aditivo[];
}) {
  const [expandido, setExpandido] = useState<string | null>(null);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-gray-200">
        <thead className="bg-gray-50">
          <tr>
            <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">PAE / Contrato</th>
            <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Fornecedor / Objeto</th>
            <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Situação</th>
            <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Vigência</th>
            <th scope="col" className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Valor Global</th>
          </tr>
        </thead>
        <tbody className="bg-white divide-y divide-gray-200">
          {dados.map((item) => {
            const isExpanded = expandido === item.id;
            const aditivosDoContrato = aditivos.filter((a) => a.contratoId === item.id);
            const prorrogado = aditivosDoContrato.some((a) => !!a.novaFimVigencia);
            const termos = aditivosDoContrato.filter((a) => !!a.linkTermo).sort((a, b) => a.data.localeCompare(b.data));
            const situacao = item.concluido
              ? { rotulo: 'Concluído', tom: 'cinza' as TomSituacaoArp }
              : situacaoVigenciaArp(item.fimVigencia);
            const linkContrato = item.contratoPdfLink || item.linkContrato;
            const ata = item.arpId ? procedimentos.find((p) => p.id === item.arpId) : undefined;
            return (
              <React.Fragment key={item.id}>
                <tr className={`hover:bg-gray-50 ${isExpanded ? 'bg-emerald-50/20' : ''}`}>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <button
                      onClick={() => setExpandido(isExpanded ? null : item.id)}
                      className="text-left group flex flex-col focus:outline-none"
                    >
                      <span className="text-sm font-bold text-emerald-700 group-hover:text-emerald-900 flex items-center gap-1">
                        Nº {item.numero}
                        {isExpanded ? <ChevronUp className="w-4 h-4 ml-1" /> : <ChevronDown className="w-4 h-4 ml-1" />}
                      </span>
                      <span className="text-xs text-gray-500 mt-1">PAE: {item.pae}</span>
                    </button>
                  </td>
                  <td className="px-6 py-4 max-w-xs">
                    <div className="text-sm font-medium text-gray-900 truncate" title={item.empresa}>{item.empresa}</div>
                    <div className="text-xs text-gray-500 mt-1 line-clamp-2" title={item.objeto}>{item.objeto}</div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${CLASSE_SITUACAO[situacao.tom]}`}
                      title="Situação calculada pelo fim da vigência (já com aditivo)"
                    >
                      {situacao.rotulo}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    <div>{formatarData(item.inicioVigencia)} a</div>
                    <div>{formatarData(item.fimVigencia)}</div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium text-gray-900">
                    {formatarMoeda(item.valorGlobal)}
                  </td>
                </tr>
                {isExpanded && (
                  <tr className="bg-emerald-50/10">
                    <td colSpan={5} className="px-6 py-4 border-b border-emerald-100">
                      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-start bg-white p-4 rounded-lg border border-emerald-100 shadow-sm">
                        <div className="space-y-4 min-w-0">
                          <div>
                            <span className="font-semibold text-gray-900 block mb-1">Detalhes do Contrato</span>
                            <div className="text-sm text-gray-700">{item.objeto}</div>
                          </div>
                          <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
                            <div>
                              <span className="font-medium text-gray-500 block">Número</span>
                              <span className="text-gray-900">{item.numero}</span>
                            </div>
                            <div>
                              <span className="font-medium text-gray-500 block">PAE</span>
                              <span className="text-gray-900">{item.pae}</span>
                            </div>
                            <div>
                              <span className="font-medium text-gray-500 block">Vigência até</span>
                              <span className="text-gray-900">{formatarData(item.fimVigencia)}</span>
                              {prorrogado && <span className="block text-xs text-gray-500">já com aditivo</span>}
                            </div>
                            <div>
                              <span className="font-medium text-gray-500 block">Valor global</span>
                              <span className="text-gray-900 whitespace-nowrap">{formatarMoeda(item.valorGlobal)}</span>
                            </div>
                            {item.fonteRecurso && (
                              <div>
                                <span className="font-medium text-gray-500 block">Fonte</span>
                                <span className="text-gray-900">{item.fonteRecurso}</span>
                              </div>
                            )}
                          </div>
                          {(item.empresa || item.cnpj || item.contatoEmail || item.contatoTelefone || item.contatosFornecedor) && (
                            <div className="text-sm">
                              <span className="font-medium text-gray-500 block">Fornecedor</span>
                              {item.empresa && <span className="text-gray-900 block font-medium">{item.empresa}</span>}
                              {item.cnpj && <span className="text-gray-700 block">CNPJ {item.cnpj}</span>}
                              {item.contatoEmail && <span className="text-gray-700 block break-all">{item.contatoEmail}</span>}
                              {(item.contatoTelefone ?? item.contatosFornecedor) && (
                                <span className="text-gray-700 block">{item.contatoTelefone ?? item.contatosFornecedor}</span>
                              )}
                            </div>
                          )}
                          <div className="text-sm text-gray-700">
                            <span className="font-medium text-gray-500 block">Fiscalização</span>
                            <div>
                              Titular: <span className="font-medium">{item.fiscalTitular || '-'}</span>
                              {(item.fiscalTitularContato ?? item.fiscalEmail) && (
                                <span className="block text-xs text-gray-500">{item.fiscalTitularContato ?? item.fiscalEmail}</span>
                              )}
                            </div>
                            <div className="mt-1">
                              Suplente: <span className="font-medium">{item.fiscalSuplente || '-'}</span>
                              {(item.fiscalSuplenteContato ?? item.fiscalSuplenteEmail) && (
                                <span className="block text-xs text-gray-500">{item.fiscalSuplenteContato ?? item.fiscalSuplenteEmail}</span>
                              )}
                            </div>
                          </div>
                          {ata && (
                            <div className="text-sm text-gray-700">
                              Originado da ata: <span className="font-medium">{ata.modalidade} {ata.numero}</span> (PAE {ata.pae})
                            </div>
                          )}
                        </div>
                        <div className="flex flex-row flex-wrap gap-2 sm:flex-col sm:flex-nowrap items-stretch">
                          {onEditar && (
                            <button
                              onClick={() => onEditar(item)}
                              className="inline-flex items-center justify-center text-white bg-red-600 hover:bg-red-700 px-4 py-2 text-sm font-medium rounded-md shadow-sm transition-colors whitespace-nowrap"
                            >
                              <Pencil className="w-4 h-4 mr-1.5" />
                              Editar Contrato
                            </button>
                          )}
                          {linkContrato && (
                            <button
                              type="button"
                              onClick={() => void abrirLink(linkContrato)}
                              className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                            >
                              <FileText className="h-4 w-4 mr-1.5 text-red-700" />Contrato (PDF)
                            </button>
                          )}
                          {termos.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => void abrirLink(a.linkTermo)}
                              className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                            >
                              <FileText className="h-4 w-4 mr-1.5 text-red-700" />Termo aditivo nº {a.numero} (PDF)
                            </button>
                          ))}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
          {dados.length === 0 && (
            <tr>
              <td colSpan={5} className="px-6 py-8 text-center text-sm text-gray-500">Nenhum contrato encontrado.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
