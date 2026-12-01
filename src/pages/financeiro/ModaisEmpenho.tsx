import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import AnexoNe from '../../components/financeiro/AnexoNe';
import { NovoPrdModal } from '../../components/prds/PainelPrds';
import { listarPrdsDoContrato } from '../../lib/prds';
import type { Contrato, Empenho } from '../../types';

const CLASSE_INPUT =
  'mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-red-500 focus:ring-red-500 sm:text-sm py-2 px-3 border bg-white';

const paraNumero = (t: string) => Number(t.replace(/\./g, '').replace(',', '.'));
const hoje = () => new Date().toISOString().slice(0, 10);
const pastaDoContrato = (c: Pick<Contrato, 'numero'>) => `Empenhos ${c.numero.replace(/[/\\]/g, '-')}`;

function Moldura({ titulo, subtitulo, onFechar, onSubmit, salvando, rotuloSalvar, erro, children }: {
  titulo: string; subtitulo: string; onFechar: () => void; onSubmit: (e: React.FormEvent) => void; salvando: boolean; rotuloSalvar: string; erro: string | null; children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-500 bg-opacity-75 overflow-y-auto" onClick={onFechar}>
      <form onSubmit={onSubmit} className="relative bg-white rounded-lg shadow-xl w-full max-w-lg p-6 my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 className="text-lg font-medium text-gray-900">{titulo}</h3>
            <p className="text-sm text-gray-500">{subtitulo}</p>
          </div>
          <button type="button" onClick={onFechar} className="text-gray-400 hover:text-gray-500" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-3">{children}</div>
        {erro && <p className="mt-3 text-sm text-red-600" role="alert">{erro}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onFechar} className="bg-white py-2 px-4 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50">Cancelar</button>
          <button type="submit" disabled={salvando} className="py-2 px-4 rounded-md text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:bg-gray-400">{salvando ? 'Salvando...' : rotuloSalvar}</button>
        </div>
      </form>
    </div>
  );
}

const semVazios = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

/** Nota de Reforço: valor somado a um empenho original (PRD) para cobrir uma fatura. */
export function NovoReforcoModal({ contrato, exercicio, origens, onFechar, onCriado }: {
  contrato: Contrato; exercicio: number; origens: Empenho[]; onFechar: () => void; onCriado: (id: string) => void;
}) {
  const { empenhos, addEmpenho } = useApp();
  const [origemId, setOrigemId] = useState(origens.length === 1 ? origens[0].id : '');
  const [numero, setNumero] = useState('');
  const [valor, setValor] = useState('');
  const [data, setData] = useState(hoje());
  const [anexo, setAnexo] = useState<{ link: string; nome: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    const valorNumero = paraNumero(valor);
    if (!origemId) return setErro('Escolha o empenho original (PRD) que esta nota reforça.');
    if (!numero.trim()) return setErro('Informe o número da Nota de Reforço.');
    if (!valor.trim() || Number.isNaN(valorNumero) || valorNumero <= 0) return setErro('Informe o valor da Nota de Reforço.');
    if (empenhos.some((x) => x.contratoId === contrato.id && x.exercicio === exercicio && x.numero.trim().toLowerCase() === numero.trim().toLowerCase())) {
      return setErro(`Já existe a NE ${numero.trim()} neste contrato em ${exercicio}.`);
    }
    setSalvando(true);
    try {
      const id = await addEmpenho(semVazios({
        contratoId: contrato.id, exercicio, tipo: 'reforco' as const, numero: numero.trim(), valor: valorNumero, neOrigemId: origemId,
        data: data ? new Date(data).toISOString() : '', anexoLink: anexo?.link, anexoNome: anexo?.nome,
      }) as Parameters<typeof addEmpenho>[0]);
      onCriado(id);
      onFechar();
    } catch (x) {
      setErro(x instanceof Error ? x.message : 'Não foi possível cadastrar a Nota de Reforço.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Moldura titulo="Nova Nota de Reforço" subtitulo={`Contrato ${contrato.numero} · ${exercicio}. Soma valor a um empenho original (PRD).`} onFechar={onFechar} onSubmit={salvar} salvando={salvando} rotuloSalvar="Cadastrar reforço" erro={erro}>
      <div>
        <label htmlFor="ref-origem" className="block text-sm font-medium text-gray-700">Empenho original (PRD) que ela reforça</label>
        <select id="ref-origem" value={origemId} onChange={(e) => setOrigemId(e.target.value)} className={CLASSE_INPUT}>
          <option value="">Selecione...</option>
          {origens.map((o) => <option key={o.id} value={o.id}>NE {o.numero}{o.prd ? ` — PRD ${o.prd}` : ''}</option>)}
        </select>
        {origens.length === 0 && <p className="mt-1 text-xs text-amber-700">Cadastre antes o empenho original (novo PRD) deste contrato.</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="ref-numero" className="block text-sm font-medium text-gray-700">Nº da Nota de Reforço</label>
          <input id="ref-numero" value={numero} onChange={(e) => setNumero(e.target.value)} className={CLASSE_INPUT} />
        </div>
        <div>
          <label htmlFor="ref-valor" className="block text-sm font-medium text-gray-700">Valor (R$)</label>
          <input id="ref-valor" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" className={CLASSE_INPUT} />
        </div>
      </div>
      <div>
        <label htmlFor="ref-data" className="block text-sm font-medium text-gray-700">Data</label>
        <input id="ref-data" type="date" value={data} onChange={(e) => setData(e.target.value)} className={CLASSE_INPUT} />
      </div>
      <div>
        <span className="block text-sm font-medium text-gray-700 mb-1">Anexo (opcional)</span>
        <AnexoNe pasta={pastaDoContrato(contrato)} link={anexo?.link} nome={anexo?.nome} onEnviado={(link, nome) => setAnexo({ link, nome })} />
      </div>
    </Moldura>
  );
}

/** Novo empenho original: vem com um novo PRD (que pode ser registrado aqui mesmo). */
export function NovoEmpenhoOriginalModal({ contrato, exercicio, onFechar, onCriado }: {
  contrato: Contrato; exercicio: number; onFechar: () => void; onCriado: (id: string) => void;
}) {
  const { empenhos, prds, processos, contratos, addEmpenho } = useApp();
  const processo = processos.find((p) => p.numero_processo === contrato.pae);
  const lista = useMemo(() => listarPrdsDoContrato(contrato.id, processo?.id, { prds, processos, empenhos, contratos }), [contrato.id, processo?.id, prds, processos, empenhos, contratos]);
  // PRDs que ainda não têm empenho original lançado neste exercício.
  const usados = new Set(empenhos.filter((e) => e.contratoId === contrato.id && e.exercicio === exercicio && e.tipo === 'origem' && e.prd).map((e) => e.prd));
  const livres = lista.filter((p) => !usados.has(p.numero));

  const [prdId, setPrdId] = useState('');
  const [registrando, setRegistrando] = useState(false);
  const [numero, setNumero] = useState('');
  const [valor, setValor] = useState('');
  const [estimativo, setEstimativo] = useState(true);
  const [data, setData] = useState(hoje());
  const [pae, setPae] = useState('');
  const [anexo, setAnexo] = useState<{ link: string; nome: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const prd = lista.find((p) => p.id === prdId);
  const escolherPrd = (id: string) => {
    setPrdId(id);
    const p = lista.find((x) => x.id === id);
    if (p) {
      setEstimativo(p.estimativo);
      setValor(p.estimativo ? '1,00' : p.valor !== undefined ? String(p.valor).replace('.', ',') : '');
      if (p.paeOrigem) setPae(p.paeOrigem);
    }
  };

  // PRD recém-registrado chega à lista um instante depois: preenche os padrões quando aparecer.
  useEffect(() => {
    if (prd && valor === '') escolherPrd(prd.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prd?.id]);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    const valorNumero = paraNumero(valor);
    if (!prd) return setErro('Escolha o PRD deste empenho (ou registre um novo).');
    if (!numero.trim()) return setErro('Informe o número da NE original.');
    if (!valor.trim() || Number.isNaN(valorNumero) || valorNumero < 0) return setErro('Informe o valor da NE (use 1,00 se for simbólico).');
    if (empenhos.some((x) => x.contratoId === contrato.id && x.exercicio === exercicio && x.numero.trim().toLowerCase() === numero.trim().toLowerCase())) {
      return setErro(`Já existe a NE ${numero.trim()} neste contrato em ${exercicio}.`);
    }
    setSalvando(true);
    try {
      const id = await addEmpenho(semVazios({
        contratoId: contrato.id, exercicio, tipo: 'origem' as const, numero: numero.trim(), valor: valorNumero, estimativo,
        prd: prd.numero, prdValor: prd.valor, prdValidade: prd.validade, paeOrigem: pae.trim(),
        data: data ? new Date(data).toISOString() : '', anexoLink: anexo?.link, anexoNome: anexo?.nome,
      }) as Parameters<typeof addEmpenho>[0]);
      onCriado(id);
      onFechar();
    } catch (x) {
      setErro(x instanceof Error ? x.message : 'Não foi possível cadastrar o empenho original.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <Moldura titulo="Novo empenho original (novo PRD)" subtitulo={`Contrato ${contrato.numero} · ${exercicio}. Cada PRD tem o seu empenho original.`} onFechar={onFechar} onSubmit={salvar} salvando={salvando} rotuloSalvar="Cadastrar empenho" erro={erro}>
        <div>
          <label htmlFor="orig-prd" className="block text-sm font-medium text-gray-700">PRD</label>
          <select id="orig-prd" value={prdId} onChange={(e) => escolherPrd(e.target.value)} className={CLASSE_INPUT}>
            <option value="">Selecione...</option>
            {livres.map((p) => <option key={p.id} value={p.id}>PRD {p.numero}{p.fonte ? ` (${p.fonte})` : ''}</option>)}
          </select>
          <button type="button" onClick={() => setRegistrando(true)} className="mt-1 text-xs font-medium text-red-700 hover:underline">+ Registrar um PRD novo</button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="orig-numero" className="block text-sm font-medium text-gray-700">Nº da NE original</label>
            <input id="orig-numero" value={numero} onChange={(e) => setNumero(e.target.value)} className={CLASSE_INPUT} />
          </div>
          <div>
            <label htmlFor="orig-valor" className="block text-sm font-medium text-gray-700">Valor da NE (R$)</label>
            <input id="orig-valor" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="1,00" className={CLASSE_INPUT} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
          <input type="checkbox" checked={estimativo} onChange={(e) => setEstimativo(e.target.checked)} className="h-4 w-4 text-red-600 border-gray-300 rounded" />
          Despesa estimativa (as faturas são cobertas por Notas de Reforço)
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="orig-data" className="block text-sm font-medium text-gray-700">Data</label>
            <input id="orig-data" type="date" value={data} onChange={(e) => setData(e.target.value)} className={CLASSE_INPUT} />
          </div>
          <div>
            <label htmlFor="orig-pae" className="block text-sm font-medium text-gray-700">PAE do PRD (opcional)</label>
            <input id="orig-pae" value={pae} onChange={(e) => setPae(e.target.value)} className={CLASSE_INPUT} />
          </div>
        </div>
        <div>
          <span className="block text-sm font-medium text-gray-700 mb-1">Anexo da NE original (opcional)</span>
          <AnexoNe pasta={pastaDoContrato(contrato)} link={anexo?.link} nome={anexo?.nome} onEnviado={(link, nome) => setAnexo({ link, nome })} />
        </div>
      </Moldura>
      {registrando && <NovoPrdModal contratoId={contrato.id} processoId={processo?.id} onFechar={() => setRegistrando(false)} onRegistrado={(chave) => escolherPrd(chave)} />}
    </>
  );
}
