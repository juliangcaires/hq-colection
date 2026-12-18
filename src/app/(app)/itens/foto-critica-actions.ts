'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { executar } from '@/lib/executar'
import { ErroDeNegocio } from '@/lib/resultado'
import { EXT_POR_MIME_IMAGEM, removerMetadados } from '@/lib/imagem'
import { caminhoDaFotoDaCritica, LIMITE_FOTO_CRITICA_BYTES, problemaDoArquivoDeFoto, urlDaFotoPropria } from '@/lib/foto-critica'

/**
 * Foto da crítica (0043): grava no bucket privado `capas`, na pasta do dono, e aponta `itens.critica_foto` para ela.
 * Trocar apaga o arquivo anterior; remover limpa a coluna e apaga o arquivo. O texto da crítica não passa por aqui.
 * A foto da leitura da série (0048) segue o mesmo caminho, em `series.critica_foto`.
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

/** Valida o arquivo enviado e o grava na pasta do usuário logado; devolve o caminho no bucket. */
async function enviarArquivo(supabase: Awaited<ReturnType<typeof createClient>>, alvoId: string, formData: FormData, existe: () => Promise<void>): Promise<string> {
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

  await existe()

  const caminho = caminhoDaFotoDaCritica(user.id, alvoId, EXT_POR_MIME_IMAGEM[limpa.mime])
  const { error: erroUpload } = await supabase.storage
    .from('capas')
    .upload(caminho, limpa.bytes, { contentType: limpa.mime, upsert: false })
  if (erroUpload) throw new Error(erroUpload.message)
  return caminho
}

async function salvarFotoDaCriticaImpl(itemIdBruto: string, formData: FormData): Promise<string> {
  const itemId = z.string().uuid().parse(itemIdBruto)
  const supabase = await createClient()

  // A RLS filtra por dono: item de outra pessoa simplesmente "não existe".
  let atual: { critica_foto: string | null } | null = null
  const caminho = await enviarArquivo(supabase, itemId, formData, async () => {
    const r = await supabase.from('itens').select('critica_foto').eq('id', itemId).maybeSingle()
    if (r.error) throw new Error(r.error.message)
    if (!r.data) throw new ErroDeNegocio('Item não encontrado')
    atual = r.data
  })
  const anterior = (atual as { critica_foto: string | null } | null)?.critica_foto

  const { error: erroUpdate } = await supabase.from('itens').update({ critica_foto: caminho }).eq('id', itemId)
  if (erroUpdate) {
    await apagarArquivo(supabase, caminho)
    throw new Error(erroUpdate.message)
  }
  if (anterior !== caminho) await apagarArquivo(supabase, anterior)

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

function revalidarSerie(serieId: string) {
  revalidatePath(`/serie/${serieId}`)
  revalidatePath('/feed')
}

async function lerSerie(supabase: Awaited<ReturnType<typeof createClient>>, serieId: string) {
  const { data, error } = await supabase.from('series').select('critica_foto').eq('id', serieId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new ErroDeNegocio('Série não encontrada')
  return data as { critica_foto: string | null }
}

/** `formData`: `file` e, opcional, `spoiler` ('1' marca). */
async function salvarFotoDaSerieImpl(serieIdBruto: string, formData: FormData): Promise<string> {
  const serieId = z.string().uuid().parse(serieIdBruto)
  const supabase = await createClient()

  let anterior: string | null = null
  const caminho = await enviarArquivo(supabase, serieId, formData, async () => {
    anterior = (await lerSerie(supabase, serieId)).critica_foto
  })

  const { data, error } = await supabase
    .from('series')
    .update({ critica_foto: caminho, critica_foto_spoiler: formData.get('spoiler') === '1' })
    .eq('id', serieId)
    .select('id')
  if (error || !data?.length) {
    await apagarArquivo(supabase, caminho)
    throw new Error(error?.message ?? 'Série não encontrada')
  }
  if (anterior !== caminho) await apagarArquivo(supabase, anterior)

  revalidarSerie(serieId)
  return caminho
}

export async function salvarFotoDaSerie(serieId: string, formData: FormData) {
  return executar(() => salvarFotoDaSerieImpl(serieId, formData))
}

async function removerFotoDaSerieImpl(serieIdBruto: string): Promise<void> {
  const serieId = z.string().uuid().parse(serieIdBruto)
  const supabase = await createClient()
  const atual = await lerSerie(supabase, serieId)
  if (!atual.critica_foto) return

  const { error } = await supabase.from('series').update({ critica_foto: null, critica_foto_spoiler: false }).eq('id', serieId)
  if (error) throw new Error(error.message)
  await apagarArquivo(supabase, atual.critica_foto)
  revalidarSerie(serieId)
}

export async function removerFotoDaSerie(serieId: string) {
  return executar(() => removerFotoDaSerieImpl(serieId))
}

async function marcarSpoilerDaFotoDaSerieImpl(serieIdBruto: string, spoilerBruto: boolean): Promise<void> {
  const serieId = z.string().uuid().parse(serieIdBruto)
  const spoiler = z.boolean().parse(spoilerBruto)
  const supabase = await createClient()
  const { data, error } = await supabase.from('series').update({ critica_foto_spoiler: spoiler }).eq('id', serieId).select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new ErroDeNegocio('Série não encontrada')
  revalidarSerie(serieId)
}

export async function marcarSpoilerDaFotoDaSerie(serieId: string, spoiler: boolean) {
  return executar(() => marcarSpoilerDaFotoDaSerieImpl(serieId, spoiler))
}

/** O que o lápis do feed precisa para abrir a edição de um dos MEUS posts. */
export type FotoDaLeitura = {
  alvo: 'volume' | 'serie'
  /** Id do item (volume) ou da série. */
  id: string
  url: string | null
  /** Volume: a marca de spoiler da crítica. Série: a marca da própria foto. */
  spoiler: boolean
  /** Por que a foto, mesmo salva, não aparece no feed (ou null se aparece). */
  aviso: string | null
}

async function lerFotoDaLeituraImpl(itemIdBruto: string, alvoBruto: 'volume' | 'serie'): Promise<FotoDaLeitura> {
  const itemId = z.string().uuid().parse(itemIdBruto)
  const alvo = z.enum(['volume', 'serie']).parse(alvoBruto)
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  const { data: item, error } = await supabase
    .from('itens')
    .select('serie_id, critica_foto, critica_spoiler, critica_privada')
    .eq('id', itemId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!item) throw new ErroDeNegocio('Item não encontrado')

  const { data: perfil } = await supabase.from('perfis').select('escopo_amigos').eq('user_id', user.id).maybeSingle()
  const semEscopo = !(perfil?.escopo_amigos as string[] | undefined)?.includes('notas_criticas')

  let id = itemId
  let caminho = item.critica_foto as string | null
  let spoiler = item.critica_spoiler === true
  let privada = item.critica_privada === true

  if (alvo === 'serie') {
    if (!item.serie_id) throw new ErroDeNegocio('Série não encontrada')
    const { data: serie, error: erroSerie } = await supabase
      .from('series')
      .select('critica_foto, critica_foto_spoiler, critica_privada')
      .eq('id', item.serie_id)
      .maybeSingle()
    if (erroSerie) throw new Error(erroSerie.message)
    if (!serie) throw new ErroDeNegocio('Série não encontrada')
    id = item.serie_id as string
    caminho = serie.critica_foto as string | null
    spoiler = serie.critica_foto_spoiler === true
    privada = serie.critica_privada === true
  }

  const aviso = privada
    ? 'Crítica privada: a foto fica salva, mas não aparece no feed.'
    : semEscopo
      ? 'Seus amigos não veem notas e críticas (Configurações): a foto fica salva, mas não aparece no feed.'
      : null
  return { alvo, id, url: urlDaFotoPropria(caminho), spoiler, aviso }
}

export async function lerFotoDaLeitura(itemId: string, alvo: 'volume' | 'serie') {
  return executar(() => lerFotoDaLeituraImpl(itemId, alvo))
}
