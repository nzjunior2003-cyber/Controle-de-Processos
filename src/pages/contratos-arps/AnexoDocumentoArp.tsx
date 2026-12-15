import { useRef, useState } from 'react';
import { ExternalLink, Paperclip } from 'lucide-react';
import { uploadArquivoContrato } from '../../lib/driveUploadService';
import { abrirLink } from '../../lib/linksSeguros';
import type { RegistroFormData } from './abas';

interface Props {
  formData: RegistroFormData;
  setFormData: (dados: RegistroFormData) => void;
  /** Texto que identifica a ARP no nome do arquivo e na pasta do Drive (número da ARP, ou o PAE). */
  referencia: string;
}

/** Anexo do PDF da ARP no Drive institucional: o mesmo em Gerenciador, Adesões e Partícipes. */
export default function AnexoDocumentoArp({ formData, setFormData, referencia }: Props) {
  const entradaArquivo = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erroAnexo, setErroAnexo] = useState<string | null>(null);

  const anexar = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    setEnviando(true);
    setErroAnexo(null);
    try {
      const ref = (referencia || 'sem número').replace(/\//g, '-');
      const extensao = arquivo.name.includes('.') ? arquivo.name.slice(arquivo.name.lastIndexOf('.')) : '.pdf';
      const renomeado = new File([arquivo], `ARP_${ref}${extensao}`, { type: arquivo.type || 'application/pdf' });
      const link = await uploadArquivoContrato(`ARP ${ref}`, renomeado);
      setFormData({ ...formData, linkArp: link, arquivoArpNome: arquivo.name });
    } catch (erro) {
      setErroAnexo(erro instanceof Error ? erro.message : 'Não foi possível anexar o arquivo.');
    } finally {
      setEnviando(false);
      if (entradaArquivo.current) entradaArquivo.current.value = '';
    }
  };

  return (
    <div>
      <h4 className="text-base font-medium text-gray-900 mb-2">Documento da ARP</h4>
      <input ref={entradaArquivo} type="file" accept=".pdf,.doc,.docx,image/*" className="hidden" onChange={(e) => anexar(e.target.files?.[0])} />
      <button
        type="button"
        onClick={() => entradaArquivo.current?.click()}
        disabled={enviando}
        className="inline-flex items-center px-3 py-2 text-sm font-medium rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
      >
        <Paperclip className="h-4 w-4 mr-2" />
        {enviando ? 'Enviando...' : formData.linkArp ? 'Trocar o arquivo da ARP' : 'Anexar ARP'}
      </button>
      {formData.linkArp && (
        <p className="mt-2 text-sm">
          <a href="#" onClick={(e) => { e.preventDefault(); void abrirLink(formData.linkArp); }} className="inline-flex items-center text-red-700 hover:underline">
            <ExternalLink className="h-4 w-4 mr-1" />
            {formData.arquivoArpNome || 'Abrir a ARP anexada'}
          </a>
        </p>
      )}
      {erroAnexo && <p className="mt-2 text-sm text-red-700" role="alert">{erroAnexo}</p>}
      <p className="mt-1 text-xs text-gray-500">O arquivo vai para o Drive institucional ao anexar; salve a ata para guardar o vínculo.</p>
    </div>
  );
}
