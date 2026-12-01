import { useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { uploadArquivoContrato } from '../../lib/driveUploadService';
import { abrirLink } from '../../lib/linksSeguros';

interface Props {
  /** Pasta (dentro de "Documentos de Contratos" no Drive) onde o arquivo cai — ex.: "Empenhos 133-2024". */
  pasta: string;
  link?: string;
  nome?: string;
  /** Chamado depois do envio ao Drive, com o link seguro de leitura e o nome do arquivo. */
  onEnviado: (link: string, nome: string) => void | Promise<void>;
  desabilitado?: boolean;
}

const LIMITE_MB = 50;

/**
 * Anexo de uma Nota de Empenho: envia o arquivo (PDF, imagem, Word ou Excel) para o
 * Drive institucional — acesso restrito, aberto só por quem está logado — e devolve o link.
 */
export default function AnexoNe({ pasta, link, nome, onEnviado, desabilitado }: Props) {
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const escolher = async (arquivo?: File) => {
    if (!arquivo) return;
    setErro(null);
    if (arquivo.size > LIMITE_MB * 1024 * 1024) {
      setErro(`Arquivo muito grande (limite de ${LIMITE_MB} MB).`);
      return;
    }
    setEnviando(true);
    try {
      const novoLink = await uploadArquivoContrato(pasta, arquivo);
      await onEnviado(novoLink, arquivo.name);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível enviar o arquivo.');
    } finally {
      setEnviando(false);
      if (entrada.current) entrada.current.value = '';
    }
  };

  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-center gap-3">
        {link && (
          <button type="button" onClick={() => abrirLink(link)} className="inline-flex items-center text-red-700 hover:underline" title={nome || 'Abrir anexo'}>
            <Paperclip className="h-4 w-4 mr-1" /> {nome || 'Abrir anexo'}
          </button>
        )}
        {!desabilitado && (
          <label className="inline-flex items-center cursor-pointer text-xs font-medium text-red-700 hover:underline">
            {enviando ? 'Enviando para o Drive...' : link ? 'Trocar anexo' : 'Enviar anexo (PDF)'}
            <input
              ref={entrada}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx"
              aria-label="Anexo da NE"
              disabled={enviando}
              onChange={(e) => escolher(e.target.files?.[0])}
              className="sr-only"
            />
          </label>
        )}
      </div>
      {erro && <p className="mt-1 text-xs text-red-600" role="alert">{erro}</p>}
    </div>
  );
}
