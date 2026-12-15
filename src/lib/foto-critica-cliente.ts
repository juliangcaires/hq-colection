import { LADO_MAXIMO_FOTO_CRITICA, LIMITE_FOTO_CRITICA_BYTES, problemaDoArquivoDeFoto } from '@/lib/foto-critica'

/**
 * No navegador: reduz a foto da crítica para no máximo 1600 px no maior lado e reencoda (WebP; JPEG se o navegador
 * não tiver encoder WebP). Redesenhar no canvas descarta Exif/GPS e aplica a orientação da foto de celular — o mesmo
 * caminho da foto de perfil (`avatar-cliente.ts`). O servidor revalida tudo.
 */
export async function prepararFotoDaCritica(arquivo: File): Promise<Blob> {
  const problema = problemaDoArquivoDeFoto(arquivo)
  if (problema) throw new Error(problema)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('Não consegui abrir essa imagem. Tente outra foto.')
  }
  try {
    const escala = Math.min(1, LADO_MAXIMO_FOTO_CRITICA / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * escala))
    canvas.height = Math.max(1, Math.round(bitmap.height * escala))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Seu navegador não conseguiu preparar a foto.')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    let blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/webp', 0.82))
    if (!blob || blob.type !== 'image/webp') blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85))
    if (!blob) throw new Error('Não consegui preparar a foto.')
    if (blob.size > LIMITE_FOTO_CRITICA_BYTES) throw new Error('A foto continua grande demais mesmo reduzida. Tente outra.')
    return blob
  } finally {
    bitmap.close()
  }
}
