/**
 * Foto da crítica (resenha), migration 0043: uma por volume, no bucket privado `capas`, na pasta do dono.
 * Funções puras, usadas no navegador (validar antes de enviar) e no servidor (revalidar).
 */

/** Teto do arquivo que chega ao servidor. O navegador já reduz a foto (ver `foto-critica-cliente.ts`). */
export const LIMITE_FOTO_CRITICA_BYTES = 5 * 1024 * 1024
/** Teto do arquivo ESCOLHIDO no aparelho, antes de reduzir (foto de câmera moderna passa fácil de 10 MB). */
export const LIMITE_FOTO_ORIGINAL_BYTES = 25 * 1024 * 1024
/** Maior lado da foto depois de reduzida, em pixels. */
export const LADO_MAXIMO_FOTO_CRITICA = 1600

export const MIMES_FOTO_CRITICA = ['image/jpeg', 'image/png', 'image/webp'] as const

/** Mensagem clara para um arquivo que não serve, ou null se o arquivo pode seguir. */
export function problemaDoArquivoDeFoto(arquivo: { type: string; size: number }, limite = LIMITE_FOTO_ORIGINAL_BYTES): string | null {
  if (arquivo.size === 0) return 'O arquivo da foto está vazio.'
  if (!(MIMES_FOTO_CRITICA as readonly string[]).includes(arquivo.type)) {
    return 'Formato não suportado. Use uma foto JPEG, PNG ou WebP.'
  }
  if (arquivo.size > limite) return `A foto passa de ${Math.round(limite / (1024 * 1024))} MB.`
  return null
}

/** Caminho no bucket: `<user>/<item>-resenha-<carimbo>.<ext>` (o mesmo formato que o check da 0043 exige). */
export function caminhoDaFotoDaCritica(userId: string, itemId: string, ext: 'jpg' | 'png' | 'webp', agora = Date.now()): string {
  return `${userId}/${itemId}-resenha-${agora}.${ext}`
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
/** Nome do arquivo (sem a pasta) de uma foto de crítica. */
export const ARQUIVO_DE_FOTO_CRITICA = new RegExp(`^${UUID}-resenha-\\d{10,16}\\.(jpg|png|webp)$`)

/** URL da foto de um post do feed; a versão (nome do arquivo) muda a cada troca, então o cache não segura a antiga. */
export function urlDaFotoDoFeed(itemId: string, versao: string | null): string | null {
  if (!versao || !ARQUIVO_DE_FOTO_CRITICA.test(versao)) return null
  return `/feed/foto/${itemId}?v=${encodeURIComponent(versao)}`
}

/** URL da foto da leitura da série (0048) num card do feed, pedida por um item dele. */
export function urlDaFotoDaSerieNoFeed(itemId: string, versao: string | null): string | null {
  if (!versao || !ARQUIVO_DE_FOTO_CRITICA.test(versao)) return null
  return `/feed/foto-serie/${itemId}?v=${encodeURIComponent(versao)}`
}

/** URL da foto da própria crítica (página do item): a rota de capas do dono, que lê a pasta pelo login. */
export function urlDaFotoPropria(caminho: string | null | undefined): string | null {
  const arquivo = caminho?.split('/').pop()
  return arquivo && ARQUIVO_DE_FOTO_CRITICA.test(arquivo) ? `/api/capa/${arquivo}` : null
}
