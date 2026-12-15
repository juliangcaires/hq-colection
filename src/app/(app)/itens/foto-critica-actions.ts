'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { executar } from '@/lib/executar'
import { ErroDeNegocio } from '@/lib/resultado'
import { EXT_POR_MIME_IMAGEM, removerMetadados } from '@/lib/imagem'
import { caminhoDaFotoDaCritica, LIMITE_FOTO_CRITICA_BYTES, problemaDoArquivoDeFoto } from '@/lib/foto-critica'

/**
 * Foto da crítica (0043): grava no bucket privado `capas`, na pasta do dono, e aponta `itens.critica_foto` para ela.
 * Trocar apaga o arquivo anterior; remover limpa a coluna e apaga o arquivo. O texto da crítica não passa por aqui.
 */

function revalidar(itemId: string) {
  revalidatePath(`/item/${itemId}`)
  revalidatePath('/feed')
}

async function apagarArquivo(supabase: Awaited<ReturnType<typeof createClient>>, caminho: string | null | undefined) {
  if (!caminho) return
  const { error } = await supabase.storage.from('capas').remove([caminho])
  if (error) console.error('[foto da crítica] não removeu arquivo antigo', caminho, error.message)
}

async function salvarFotoDaCriticaImpl(itemIdBruto: string, formData: FormData): Promise<string> {
  const itemId = z.string().uuid().parse(itemIdBruto)
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  const file = formData.get('file')
  if (!(file instanceof File)) throw new ErroDeNegocio('Nenhuma foto enviada.')
  const problema = problemaDoArquivoDeFoto(file, LIMITE_FOTO_CRITICA_BYTES)
  if (problema) throw new ErroDeNegocio(problema)

  // O tipo vem dos bytes, não do cabeçalho; os metadados (GPS, aparelho) saem mesmo que o navegador não tenha tirado.
  const limpa = removerMetadados(new Uint8Array(await file.arrayBuffer()))
  if (!limpa) throw new ErroDeNegocio('Arquivo de imagem inválido ou corrompido. Use JPEG, PNG ou WebP.')

  // A RLS filtra por dono: item de outra pessoa simplesmente "não existe".
  const { data: atual, error: erroItem } = await supabase.from('itens').select('critica_foto').eq('id', itemId).maybeSingle()
  if (erroItem) throw new Error(erroItem.message)
  if (!atual) throw new ErroDeNegocio('Item não encontrado')

  const caminho = caminhoDaFotoDaCritica(user.id, itemId, EXT_POR_MIME_IMAGEM[limpa.mime])
  const { error: erroUpload } = await supabase.storage
    .from('capas')
    .upload(caminho, limpa.bytes, { contentType: limpa.mime, upsert: false })
  if (erroUpload) throw new Error(erroUpload.message)

  const { error: erroUpdate } = await supabase.from('itens').update({ critica_foto: caminho }).eq('id', itemId)
  if (erroUpdate) {
    await apagarArquivo(supabase, caminho)
    throw new Error(erroUpdate.message)
  }
  if (atual.critica_foto !== caminho) await apagarArquivo(supabase, atual.critica_foto)

  revalidar(itemId)
  return caminho
}

export async function salvarFotoDaCritica(itemId: string, formData: FormData) {
  return executar(() => salvarFotoDaCriticaImpl(itemId, formData))
}

async function removerFotoDaCriticaImpl(itemIdBruto: string): Promise<void> {
  const itemId = z.string().uuid().parse(itemIdBruto)
  const supabase = await createClient()
  const { data: atual, error } = await supabase.from('itens').select('critica_foto').eq('id', itemId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!atual) throw new ErroDeNegocio('Item não encontrado')
  if (!atual.critica_foto) return

  const { error: erroUpdate } = await supabase.from('itens').update({ critica_foto: null }).eq('id', itemId)
  if (erroUpdate) throw new Error(erroUpdate.message)
  await apagarArquivo(supabase, atual.critica_foto)
  revalidar(itemId)
}

export async function removerFotoDaCritica(itemId: string) {
  return executar(() => removerFotoDaCriticaImpl(itemId))
}
