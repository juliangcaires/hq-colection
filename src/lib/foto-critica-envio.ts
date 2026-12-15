import { salvarFotoDaCritica } from '@/app/(app)/itens/foto-critica-actions'
import type { FotoNova } from '@/components/itens/campo-foto-da-critica'

/**
 * Envia a foto já preparada no navegador (`CampoFotoDaCritica`) para o item. Devolve a mensagem de erro, ou null se deu
 * certo. Quem chama já salvou o texto: falhar aqui não desfaz nada, só avisa.
 */
export async function enviarFotoDaCritica(itemId: string, foto: FotoNova): Promise<string | null> {
  const ext = foto.blob.type === 'image/webp' ? 'webp' : foto.blob.type === 'image/png' ? 'png' : 'jpg'
  const fd = new FormData()
  fd.append('file', new File([foto.blob], `foto.${ext}`, { type: foto.blob.type }))
  try {
    const r = await salvarFotoDaCritica(itemId, fd)
    if (!r.ok) return r.erro
  } catch {
    return 'Falha de conexão ao enviar a foto.'
  }
  URL.revokeObjectURL(foto.url)
  return null
}
