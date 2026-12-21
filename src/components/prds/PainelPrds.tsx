import { useMemo, useState } from 'react';
import { Paperclip, Pencil, Plus, Trash2, X } from 'lucide-react';
import { abrirLink } from '../../lib/linksSeguros';
import { useApp } from '../../context/AppContext';
import { formatarMoeda } from '../../lib/contratos';
import { MENSAGEM_FONTE_PRD, OPCOES_FONTE_PRD, listarPrdsDoContrato, normalizarPrd, podeRegistrarPrd, slugFonte } from '../../lib/prds';

const CLASSE_INPUT =
  'mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border';

interface Props {
  /** PRDs do contrato (Financeiro) e/ou do processo (Apoio): aparecem juntos. */
  contratoId?: string;
  processoId?: string;
}

const formatarData = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '');

/**
 * Lista os PRDs de um contrato/processo (um contrato pode ter vários no ano,
 * cada um com seu empenho original) e deixa Apoio/Financeiro/Master registrar
 * um novo. O mesmo PRD não pode ser inserido duas vezes (trava no banco).
 */
export default function PainelPrds({ contratoId, processoId }: Props) {
  const { prds, processos, empenhos, contratos, usuarioAtual, deletePrd } = useApp();
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);

  const excluir = async (id: string, numero: string, fonte?: string) => {
    if (!window.confirm(`Excluir o PRD ${numero}${fonte ? ` (${fonte})` : ''}? Esta ação não pode ser desfeita (fica no registro de auditoria).`)) return;
    try {
      await deletePrd(id);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Não foi possível excluir o PRD.');
    }
  };

  const processo = processoId ? processos.find((p) => p.id === processoId) : undefined;
  const contratoDoProcesso = processo ? contratos.find((c) => c.pae === processo.numero_processo) : undefined;
  const idContrato = contratoId ?? contratoDoProcesso?.id;
  const idProcesso = processoId ?? (idContrato ? processos.find((p) => p.numero_processo === contratos.find((c) => c.id === idContrato)?.pae)?.id : undefined);

  const lista = useMemo(() => listarPrdsDoContrato(idContrato, idProcesso, { prds, processos, empenhos, contratos }), [prds, processos, empenhos, contratos, idContrato, idProcesso]);

  const pode = podeRegistrarPrd(usuarioAtual?.perfil);
  const total = lista.length;
  const ehMaster = usuarioAtual?.perfil === 'master';

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4" data-testid="painel-prds">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-gray-900">PRDs {total > 0 ? `(${total})` : ''}</h3>
        {pode && (
          <button type="button" onClick={() => setAberto(true)} className="inline-flex items-center text-sm font-medium text-red-700 hover:underline">
            <Plus className="h-4 w-4 mr-1" /> Registrar PRD
          </button>
        )}
      </div>
      {total === 0 ? (
        <p className="mt-2 text-sm text-gray-500">Nenhum PRD registrado.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100 text-sm">
          {lista.map((p) => {
            const origens = idContrato ? empenhos.filter((e) => e.contratoId === idContrato && e.tipo === 'origem' && normalizarPrd(e.prd ?? '') === p.numero) : [];
            const reforcos = empenhos.filter((e) => e.contratoId === idContrato && e.tipo !== 'origem' && origens.some((o) => o.id === e.neOrigemId));
            return (
              <li key={p.id} className="py-2">
                <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                  <span className="font-medium">PRD {p.numero}{p.fonte ? ` (${p.fonte})` : ''}</span>
                  <span>{p.valor !== undefined && p.valor !== null ? formatarMoeda(p.valor) : ''}{p.estimativo ? ' (estimativo)' : ''}</span>
                  {p.validade && <span className="text-gray-500">até {formatarData(p.validade)}</span>}
                  {p.paeOrigem && <span className="text-gray-500">PAE {p.paeOrigem}</span>}
                  {pode && p.origem === 'registro' && (
                    <span className="ml-auto inline-flex items-center gap-3">
                      <button type="button" onClick={() => setEditando(p.id)} className="inline-flex items-center text-xs text-gray-600 hover:text-red-700" title="Editar valor, validade e PAE do PRD">
                        <Pencil className="h-3.5 w-3.5 mr-1" />Editar
                      </button>
                      {ehMaster && (
                        <button type="button" onClick={() => excluir(p.id, p.numero, p.fonte)} className="inline-flex items-center text-xs text-gray-600 hover:text-red-700" title="Excluir o PRD (só Master)">
                          <Trash2 className="h-3.5 w-3.5 mr-1" />Excluir
                        </button>
                      )}
                    </span>
                  )}
                </div>
                {pode && p.origem === 'antigo' && (
                  <p className="mt-0.5 text-xs text-gray-500">PRD digitado no processo ou na NE: corrija-o lá (ou registre-o aqui para poder editá-lo).</p>
                )}
                {origens.length > 0 && (
                  <div className="mt-0.5 text-xs text-gray-600 flex flex-wrap gap-x-4 gap-y-0.5">
                    {origens.map((o) => (
                      <span key={o.id} className="inline-flex items-center gap-1">
                        NE original {o.numero} — {formatarMoeda(o.valor)}
                        {o.anexoLink && (
                          <button type="button" onClick={() => abrirLink(o.anexoLink)} className="inline-flex items-center text-red-700 hover:underline" title={o.anexoNome || 'Abrir anexo da NE'}>
                            <Paperclip className="h-3.5 w-3.5" />{o.anexoNome || 'anexo'}
                          </button>
                        )}
                      </span>
                    ))}
                    <span>{reforcos.length ? `Reforços: ${reforcos.map((r) => `${r.numero} (${formatarMoeda(r.valor)})`).join(', ')}` : 'sem reforços'}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editando && <EditarPrdModal id={editando} onFechar={() => setEditando(null)} />}
      {aberto && <NovoPrdModal contratoId={idContrato} processoId={idProcesso} onFechar={() => setAberto(false)} />}
    </div>
  );
}

export function NovoPrdModal({ contratoId, processoId, onFechar, onRegistrado }: { contratoId?: string; processoId?: string; onFechar: () => void; onRegistrado?: (chave: string) => void }) {
  const { addPrd, processos, contratos } = useApp();
  // Sugere a fonte do processo/contrato (se for uma das opções); dá para trocar.
  const sugerida = [processos.find((p) => p.id === processoId)?.fonte, contratos.find((c) => c.id === contratoId)?.fonteRecurso]
    .find((f) => OPCOES_FONTE_PRD.some((o) => slugFonte(o) === slugFonte(f)));
  const [fonte, setFonte] = useState(OPCOES_FONTE_PRD.find((o) => slugFonte(o) === slugFonte(sugerida)) ?? '');
  const [numero, setNumero] = useState('');
  const [valor, setValor] = useState('');
  const [estimativo, setEstimativo] = useState(false);
  const [validade, setValidade] = useState('');
  const [pae, setPae] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    const valorNumero = Number(valor.replace(/\./g, '').replace(',', '.'));
    if (!normalizarPrd(numero)) return setErro('Informe o PRD no formato número/ano (ex.: 10/2026).');
    if (!fonte) return setErro(MENSAGEM_FONTE_PRD);
    if (valor.trim() === '' || Number.isNaN(valorNumero) || valorNumero < 0) return setErro('Informe o valor do PRD (use 1,00 se for simbólico).');
    setSalvando(true);
    try {
      const chave = await addPrd({ numero, fonte, valor: valorNumero, estimativo, validade, paeOrigem: pae.trim(), processoId, contratoId });
      onRegistrado?.(chave);
      onFechar();
    } catch (erroSalvar) {
      setErro(erroSalvar instanceof Error ? erroSalvar.message : 'Não foi possível registrar o PRD.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-500 bg-opacity-75" onClick={onFechar}>
      <form onSubmit={salvar} className="relative bg-white rounded-lg shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 className="text-lg font-medium text-gray-900">Registrar PRD</h3>
            <p className="text-sm text-gray-500">Pedido de Realização de Despesa. O mesmo PRD (número + fonte) não pode ser inserido duas vezes.</p>
          </div>
          <button type="button" onClick={onFechar} className="text-gray-400 hover:text-gray-500" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label htmlFor="prd-numero" className="block text-sm font-medium text-gray-700">Nº do PRD</label>
            <input id="prd-numero" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Ex.: 64/2026" className={CLASSE_INPUT} />
          </div>
          <div>
            <label htmlFor="prd-fonte" className="block text-sm font-medium text-gray-700">Fonte de despesa</label>
            <select id="prd-fonte" value={fonte} onChange={(e) => setFonte(e.target.value)} className={`${CLASSE_INPUT} bg-white`}>
              <option value="">Selecione...</option>
              {OPCOES_FONTE_PRD.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <p className="mt-1 text-xs text-gray-500">O mesmo número de PRD pode existir em fontes diferentes (ex.: 10/2026 Tesouro e 10/2026 FEBOM).</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prd-valor" className="block text-sm font-medium text-gray-700">Valor (R$)</label>
              <input id="prd-valor" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="1,00" className={CLASSE_INPUT} />
            </div>
            <div>
              <label htmlFor="prd-validade" className="block text-sm font-medium text-gray-700">Validade</label>
              <input id="prd-validade" type="date" value={validade} onChange={(e) => setValidade(e.target.value)} className={CLASSE_INPUT} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
            <input type="checkbox" checked={estimativo} onChange={(e) => setEstimativo(e.target.checked)} className="h-4 w-4 text-red-600 border-gray-300 rounded" />
            Valor estimativo (as faturas são cobertas por Notas de Reforço)
          </label>
          <div>
            <label htmlFor="prd-pae" className="block text-sm font-medium text-gray-700">PAE do PRD (opcional)</label>
            <input id="prd-pae" value={pae} onChange={(e) => setPae(e.target.value)} className={CLASSE_INPUT} />
          </div>
        </div>
        {erro && <p className="mt-3 text-sm text-red-600" role="alert">{erro}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onFechar} className="bg-white py-2 px-4 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50">Cancelar</button>
          <button type="submit" disabled={salvando} className="py-2 px-4 rounded-md text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400">{salvando ? 'Salvando...' : 'Registrar PRD'}</button>
        </div>
      </form>
    </div>
  );
}

/** Edita o que pode mudar num PRD registrado: valor, estimativo, validade e PAE. Número e fonte formam a chave (trava de duplicidade) e não mudam. */
export function EditarPrdModal({ id, onFechar }: { id: string; onFechar: () => void }) {
  const { prds, updatePrd } = useApp();
  const prd = prds.find((p) => p.id === id);
  const [valor, setValor] = useState(prd ? String(prd.valor).replace('.', ',') : '');
  const [estimativo, setEstimativo] = useState(prd?.estimativo ?? false);
  const [validade, setValidade] = useState(prd?.validade ?? '');
  const [pae, setPae] = useState(prd?.paeOrigem ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (!prd) return null;

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    const valorNumero = Number(valor.replace(/\./g, '').replace(',', '.'));
    if (valor.trim() === '' || Number.isNaN(valorNumero) || valorNumero < 0) return setErro('Informe o valor do PRD (use 1,00 se for simbólico).');
    setSalvando(true);
    try {
      await updatePrd(id, { valor: valorNumero, estimativo, validade, paeOrigem: pae.trim() });
      onFechar();
    } catch (erroSalvar) {
      setErro(erroSalvar instanceof Error ? erroSalvar.message : 'Não foi possível salvar o PRD.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-500 bg-opacity-75" onClick={onFechar}>
      <form onSubmit={salvar} className="relative bg-white rounded-lg shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 className="text-lg font-medium text-gray-900">Editar PRD {prd.numero} ({prd.fonte})</h3>
            <p className="text-sm text-gray-500">O número e a fonte não mudam. Para corrigi-los, o Master exclui o PRD e registra de novo.</p>
          </div>
          <button type="button" onClick={onFechar} className="text-gray-400 hover:text-gray-500" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-prd-valor" className="block text-sm font-medium text-gray-700">Valor (R$)</label>
              <input id="edit-prd-valor" value={valor} onChange={(e) => setValor(e.target.value)} className={CLASSE_INPUT} />
            </div>
            <div>
              <label htmlFor="edit-prd-validade" className="block text-sm font-medium text-gray-700">Validade</label>
              <input id="edit-prd-validade" type="date" value={validade} onChange={(e) => setValidade(e.target.value)} className={CLASSE_INPUT} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
            <input type="checkbox" checked={estimativo} onChange={(e) => setEstimativo(e.target.checked)} className="h-4 w-4 text-red-600 border-gray-300 rounded" />
            Valor estimativo (as faturas são cobertas por Notas de Reforço)
          </label>
          <div>
            <label htmlFor="edit-prd-pae" className="block text-sm font-medium text-gray-700">PAE do PRD (opcional)</label>
            <input id="edit-prd-pae" value={pae} onChange={(e) => setPae(e.target.value)} className={CLASSE_INPUT} />
          </div>
        </div>
        {erro && <p className="mt-3 text-sm text-red-600" role="alert">{erro}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onFechar} className="bg-white py-2 px-4 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50">Cancelar</button>
          <button type="submit" disabled={salvando} className="py-2 px-4 rounded-md text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400">{salvando ? 'Salvando...' : 'Salvar'}</button>
        </div>
      </form>
    </div>
  );
}
