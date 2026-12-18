import { salvarFotoDaCritica, salvarFotoDaSerie } from '@/app/(app)/itens/foto-critica-actions'
import type { FotoNova } from '@/components/itens/campo-foto-da-critica'

function formularioDaFoto(foto: FotoNova): FormData {
  const ext = foto.blob.type === 'image/webp' ? 'webp' : foto.blob.type === 'image/png' ? 'png' : 'jpg'
  const fd = new FormData()
  fd.append('file', new File([foto.blob], `foto.${ext}`, { type: foto.blob.type }))
  return fd
}

/** Devolve o nome do arquivo gravado (a "versão" da URL do feed) ou a mensagem de erro. */
export type EnvioDeFoto = { versao: string; erro: null } | { versao: null; erro: string }

async function enviar(foto: FotoNova, acao: () => ReturnType<typeof salvarFotoDaCritica>): Promise<EnvioDeFoto> {
  let caminho: string
  try {
    const r = await acao()
    if (!r.ok) return { versao: null, erro: r.erro }
    caminho = r.data
  } catch {
    return { versao: null, erro: 'Falha de conexão ao enviar a foto.' }
  }
  URL.revokeObjectURL(foto.url)
  return { versao: caminho.split('/').pop()!, erro: null }
}

export function enviarFotoDoVolume(itemId: string, foto: FotoNova): Promise<EnvioDeFoto> {
  return enviar(foto, () => salvarFotoDaCritica(itemId, formularioDaFoto(foto)))
}

/** Foto da leitura da série (0048). */
export function enviarFotoDaSerie(serieId: string, foto: FotoNova, spoiler: boolean): Promise<EnvioDeFoto> {
  const fd = formularioDaFoto(foto)
  if (spoiler) fd.append('spoiler', '1')
  return enviar(foto, () => salvarFotoDaSerie(serieId, fd))
}

/**
 * Envia a foto já preparada no navegador (`CampoFotoDaCritica`) para o item. Devolve a mensagem de erro, ou null se deu
 * certo. Quem chama já salvou o texto: falhar aqui não desfaz nada, só avisa.
 */
export async function enviarFotoDaCritica(itemId: string, foto: FotoNova): Promise<string | null> {
  return (await enviarFotoDoVolume(itemId, foto)).erro
}
