import { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatarMoeda } from '../../lib/contratos';
import { ordenarContratos } from '../../lib/contratosFinanceiro';
import { pagamentosForaDoSaldo } from '../../lib/financeiro';

/**
 * Pagamentos lançados antes de o saldo passar a cair no lançamento: mostra, por
 * contrato, o saldo de hoje e o de depois, e desconta só com confirmação. Some
 * quando não há nada a descontar.
 */
export default function AjusteSaldos() {
  const { usuarioAtual, contratos, pagamentos, execucoes, descontarPagamentosLancados } = useApp();
  const podeAjustar = usuarioAtual?.perfil === 'master' || usuarioAtual?.perfil === 'financeiro';
  const [aberto, setAberto] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState('');

  const pendentes = useMemo(() => (podeAjustar ? pagamentosForaDoSaldo(pagamentos, execucoes) : []), [podeAjustar, pagamentos, execucoes]);
  const linhas = useMemo(
    () =>
      ordenarContratos(contratos)
        .map((contrato) => {
          const itens = pendentes.filter((x) => x.pagamento.contratoId === contrato.id);
          return { contrato, itens, valor: itens.reduce((acc, x) => acc + x.valor, 0) };
        })
        .filter((l) => l.itens.length > 0),
    [contratos, pendentes],
  );
  if (linhas.length === 0) return null;

  const quantidade = linhas.reduce((acc, l) => acc + l.itens.length, 0);
  const total = linhas.reduce((acc, l) => acc + l.valor, 0);

  const descontar = async (ids: string[], valor: number) => {
    if (!window.confirm(`Descontar ${formatarMoeda(valor)} do saldo (${ids.length} pagamento(s))?`)) return;
    setGravando(true);
    setErro('');
    try {
      await descontarPagamentosLancados(ids);
    } catch (e) {
      setErro('Não foi possível descontar tudo: ' + (e instanceof Error ? e.message : String(e)) + ' O que já foi descontado não será repetido.');
    } finally {
      setGravando(false);
    }
  };

  return (
    <section aria-label="Pagamentos ainda não descontados" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>
          <strong>{quantidade} pagamento(s) já lançado(s)</strong> ainda não saíram do saldo dos contratos: {formatarMoeda(total)}.
        </p>
        <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} className="rounded-md border border-amber-300 bg-white px-3 py-1.5 font-medium hover:bg-amber-100">
          {aberto ? 'Fechar' : 'Conferir'}
        </button>
      </div>
      {erro && <p className="mt-2 text-red-700" role="alert">{erro}</p>}
      {aberto && (
        <div className="mt-3 space-y-3">
          <p className="text-xs">Se o saldo de um contrato já foi corrigido à mão contando esses pagamentos, não desconte de novo: deixe esse contrato de fora.</p>
          <ul className="divide-y divide-amber-200">
            {linhas.map(({ contrato, itens, valor }) => {
              const saldo = contrato.saldoAtualFinanceiro ?? 0;
              return (
                <li key={contrato.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 break-words">
                    <strong>Contrato {contrato.numero}</strong> · {contrato.empresa} · {itens.length} pagamento(s)
                    <span className="block text-xs">
                      Saldo {formatarMoeda(saldo)} − {formatarMoeda(valor)} ={' '}
                      <strong className={saldo - valor < 0 ? 'text-red-700' : ''}>{formatarMoeda(saldo - valor)}</strong>
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={gravando}
                    onClick={() => descontar(itens.map((x) => x.pagamento.id), valor)}
                    aria-label={`Descontar do contrato ${contrato.numero}`}
                    className="rounded-md border border-amber-300 bg-white px-3 py-1 text-xs font-medium hover:bg-amber-100 disabled:opacity-50"
                  >
                    Descontar
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            disabled={gravando}
            onClick={() => descontar(linhas.flatMap((l) => l.itens.map((x) => x.pagamento.id)), total)}
            className="rounded-md bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800 disabled:bg-gray-400"
          >
            {gravando ? 'Descontando...' : `Descontar todos (${formatarMoeda(total)})`}
          </button>
        </div>
      )}
    </section>
  );
}
