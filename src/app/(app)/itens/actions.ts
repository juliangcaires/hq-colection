'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { executar } from '@/lib/executar'
import { ErroDeNegocio } from '@/lib/resultado'
import {
  adquirirLoteSchema,
  aCaminhoLoteSchema,
  aCaminhoPorItemSchema,
  estadoItemSchema,
  notaSchema,
  candidatoCapaSchema,
  criarVolumesInputSchema,
  itemInputSchema,
  type ACaminhoInput,
  type ACaminhoPorItemInput,
  type AdquirirInput,
  type CriarVolumesInput,
  type ItemInput,
} from '@/lib/schemas'
import type { TipoObra } from '@/lib/types'
import { type CandidatoCapa } from '@/lib/capa-busca'
import {
  aplicarCapaDeApi,
  aplicarFotoDoUsuario,
  chavesDoItem,
  registrarMemoriaGlobal,
  usuarioContribuiCapas,
} from '@/lib/capa-catalogo'
import { normalizarTermoBusca } from '@/lib/capa-termo'
import { escaparLike } from '@/lib/like'
import { novoCaminhoDeCapa, removerCapaAntiga, urlsDeCapas } from '@/lib/supabase/capas'

const LIMITE_CAPA_BYTES = 5 * 1024 * 1024
const EXT_POR_MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
import { FUSO_DO_APP, hojeIso } from '@/lib/datas'
import { dataDeLeituraSchema, validarDataDeLeitura } from '@/lib/leituras'
import { MAX_VOLUMES_DO_LOTE, type VolumeDoLote } from '@/lib/leitura-lote'
import { lancarErroRpc } from '@/lib/rpc'
import { avisarLeituraPorPush } from '@/lib/push-servidor'
import { alimentarCatalogoComItem } from '@/lib/isbn-supabase'
import { gravarChaveDoItem } from '@/lib/obra-chaves'
import { patchACaminho, patchAdquirir } from '@/lib/a-caminho'

function revalidateListagens(itemId?: string) {
  revalidatePath('/colecao')
  revalidatePath('/desejos')
  revalidatePath('/')
  if (itemId) revalidatePath(`/item/${itemId}`)
}

function dadosDoItem(p: ItemInput) {
  return {
    serie_id: p.serie_id || null,
    titulo: p.titulo,
    numero_volume: p.numero_volume ?? null,
    tipo: p.tipo,
    isbn: p.isbn || null,
    estado: p.estado,
    prioridade: p.prioridade,
    preco: p.preco ?? null,
    loja: p.loja || null,
    data_aquisicao: p.data_aquisicao || null,
    nota: p.nota ?? null,
    critica: p.critica || null,
    lido_em: p.estado === 'lido' ? p.lido_em || null : null,
    critica_privada: p.critica_privada,
    critica_spoiler: p.critica_spoiler,
    // "Leitura antiga" (0047): a chave só vai marcada, para nada mudar em quem não usa a opção.
    ...(p.estado === 'lido' && p.feed_sem_post && { feed_sem_post: true }),
    // Chave só quando informada: no banco, ausente mantém o vínculo atual (formulários que não conhecem variante).
    ...(p.variante_de !== undefined && { variante_de: p.variante_de || null }),
    // Capa variante (0041): idem; o nome só acompanha a marca.
    ...(p.capa_variante !== undefined && { capa_variante: p.capa_variante, capa_variante_nome: p.capa_variante ? p.capa_variante_nome || null : null }),
    // "A caminho" (0038): idem: ausente mantém o que está gravado (quick add, ISBN e o app antigo não conhecem os campos).
    ...(p.pedido_em !== undefined && { pedido_em: p.pedido_em || null }),
    ...(p.previsao_chegada !== undefined && { previsao_chegada: p.previsao_chegada || null }),
    // Compra do lote (0039): o formulário só manda null (ao tirar a marcação); ausente mantém.
    ...(p.compra_id === null && { compra_id: null }),
  }
}

function catalogoDoItem(p: ItemInput) {
  return {
    isbn: p.isbn,
    titulo: p.titulo,
    serieId: p.serie_id,
    numeroVolume: p.numero_volume,
    tipo: p.tipo,
    tagIds: p.tagIds,
  }
}

async function createItemImpl(input: ItemInput) {
  const parsed = itemInputSchema.parse(input)
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  // Item e tags numa transação só (migration 0007): se as tags falham, o item não fica pela metade.
  const { data, error } = await supabase.rpc('item_salvar', {
    p_id: null,
    p_dados: dadosDoItem(parsed),
    p_tag_ids: parsed.tagIds,
  })
  if (error) lancarErroRpc(error)

  // Catálogo é acessório: nunca derruba o salvamento (a função não lança).
  await alimentarCatalogoComItem(supabase, data as string, catalogoDoItem(parsed))
  await gravarChaveDoItem(supabase, data as string)
  if (parsed.estado === 'lido' && !parsed.feed_sem_post) await avisarLeituraPorPush(supabase, data as string)

  revalidateListagens()
  return data as string
}

export async function createItem(input: ItemInput) {
  return executar(() => createItemImpl(input))
}

async function updateItemImpl(id: string, input: ItemInput) {
  const parsed = itemInputSchema.parse(input)
  const itemId = z.string().uuid().parse(id)
  const supabase = await createClient()

  const { error } = await supabase.rpc('item_salvar', {
    p_id: itemId,
    p_dados: dadosDoItem(parsed),
    p_tag_ids: parsed.tagIds,
  })
  if (error) lancarErroRpc(error)

  await alimentarCatalogoComItem(supabase, itemId, catalogoDoItem(parsed))
  await gravarChaveDoItem(supabase, itemId)
  if (parsed.estado === 'lido' && !parsed.feed_sem_post) await avisarLeituraPorPush(supabase, itemId)

  revalidateListagens(itemId)
}

export async function updateItem(id: string, input: ItemInput) {
  return executar(() => updateItemImpl(id, input))
}

async function deleteItemImpl(id: string) {
  const supabase = await createClient()
  const { data: existente, error: erroBusca } = await supabase
    .from('itens')
    .select('capa_url, critica_foto')
    .eq('id', id)
    .maybeSingle()
  if (erroBusca) throw new Error(erroBusca.message)
  if (!existente) throw new ErroDeNegocio('Item não encontrado')

  const { error } = await supabase.from('itens').delete().eq('id', id)
  if (error) throw new Error(error.message)
  await removerCapaAntiga(supabase, existente.capa_url, null)
  // A foto da crítica (0043) vai junto com o item.
  await removerCapaAntiga(supabase, existente.critica_foto, null)
  revalidateListagens()
}

export async function deleteItem(id: string) {
  return executar(() => deleteItemImpl(id))
}

/**
 * Fluxo B — marcar aquisição a partir da lista de desejos, de um item ou de vários.
 *
 * Preço, loja e data são iguais para todo o lote, então um `.in()` resolve — não
 * precisa do `Promise.all` por linha que `adicionarItensASerie` faz (lá o número
 * do volume muda a cada item). O preço é UNITÁRIO: vai o mesmo valor em cada um.
 */
async function marcarAdquiriEmLoteImpl(itemIds: string[], input: AdquirirInput) {
  const parsed = adquirirLoteSchema.parse({ ...input, itemIds })
  const supabase = await createClient()
  const dados = { ...parsed, data_aquisicao: parsed.data_aquisicao || hojeIso(FUSO_DO_APP) }

  // Desejo comum: loja/preço do diálogo (vazio = sem valor), como sempre. A caminho (0038): a compra já tem loja e
  // preço do pedido, então vazio mantém (igual ao "Chegou"). Dois updates porque o patch muda; cada um filtra o seu.
  const comuns = await supabase
    .from('itens')
    .update(patchAdquirir(dados, false))
    .in('id', parsed.itemIds)
    .eq('estado', 'desejo')
    .is('pedido_em', null)
    .select('id')
  if (comuns.error) throw new Error(comuns.error.message)
  const aCaminho = await supabase
    .from('itens')
    .update(patchAdquirir(dados, true))
    .in('id', parsed.itemIds)
    .eq('estado', 'desejo')
    .not('pedido_em', 'is', null)
    .select('id')
  if (aCaminho.error) throw new Error(aCaminho.error.message)

  const n = (comuns.data ?? []).length + (aCaminho.data ?? []).length
  if (n === 0) {
    throw new ErroDeNegocio('Esses itens já não estão na lista de desejos.')
  }

  revalidateListagens()
  for (const id of parsed.itemIds) revalidatePath(`/item/${id}`)
  return n
}

export async function marcarAdquiriEmLote(itemIds: string[], input: AdquirirInput) {
  return executar(() => marcarAdquiriEmLoteImpl(itemIds, input))
}

/**
 * "Chegou": o item a caminho (desejo com `pedido_em`, migration 0038) vira `comprado`, com `data_aquisicao` = hoje
 * (editável depois no item). Loja e preço pago ficam como estão; `pedido_em` e `previsao_chegada` também ficam,
 * como histórico do pedido (fora de desejo eles não marcam mais nada). Só mexe em quem ainda está a caminho.
 */
async function marcarChegouImpl(itemIds: string[]) {
  const ids = z.array(z.string().uuid()).min(1, 'Selecione ao menos um item').max(500).parse(itemIds)
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('itens')
    .update({ estado: 'comprado', data_aquisicao: hojeIso(FUSO_DO_APP) })
    .in('id', ids)
    .eq('estado', 'desejo')
    .not('pedido_em', 'is', null)
    .select('id')
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) throw new ErroDeNegocio('Esses itens já não estão a caminho.')

  revalidateListagens()
  revalidatePath('/series')
  for (const id of ids) revalidatePath(`/item/${id}`)
  return data.length
}

export async function marcarChegou(itemIds: string[]) {
  return executar(() => marcarChegouImpl(itemIds))
}

/**
 * "A caminho" em lote, modo "mesma compra" (0038/0039): os desejos selecionados viram "comprei, ainda não chegou" com os
 * mesmos pedido, previsão, loja e preço, ligados por um `compra_id` novo (gerado aqui; com um item só, fica sem compra).
 * Só age sobre desejos do próprio usuário (o resto é ignorado; volta quantos foram marcados). Quem já está a caminho tem
 * pedido e previsão atualizados e passa para a compra nova. Loja e preço vazios mantêm o que o item já tem.
 *
 * Update direto (como o Adquirir/Chegou), não `item_salvar`: o RPC regrava o item inteiro e as tags, e aqui só mudam
 * quatro colunas. O gatilho `trg_itens_limpar_presente_a_caminho` da 0038 é `after update of pedido_em`, então a reserva
 * de presente some do mesmo jeito que pelo formulário.
 */
async function marcarACaminhoEmLoteImpl(itemIds: string[], input: ACaminhoInput) {
  const parsed = aCaminhoLoteSchema.parse({ itemIds, dados: input })
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  const { data, error } = await supabase
    .from('itens')
    .update({ ...patchACaminho(parsed.dados), compra_id: parsed.itemIds.length > 1 ? crypto.randomUUID() : null })
    .in('id', parsed.itemIds)
    .eq('user_id', user.id)
    .eq('estado', 'desejo')
    .select('id')
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) throw new ErroDeNegocio('Nenhum dos itens selecionados está na lista de desejos.')

  revalidateListagens()
  revalidatePath('/series')
  for (const id of parsed.itemIds) revalidatePath(`/item/${id}`)
  return data.length
}

export async function marcarACaminhoEmLote(itemIds: string[], input: ACaminhoInput) {
  return executar(() => marcarACaminhoEmLoteImpl(itemIds, input))
}

/**
 * "A caminho" em lote, modo "cada um com sua data" (0039): pedido, previsão, loja e preço de cada item. As regras do
 * lote valem item a item (só desejo do usuário; loja/preço vazios mantêm; previsão não antes do pedido — um item
 * inválido recusa a lista inteira, sem gravar nada). Cada item fica sem compra (sai da compra em que estava).
 */
async function marcarACaminhoPorItemImpl(lista: ACaminhoPorItemInput) {
  const parsed = aCaminhoPorItemSchema.parse(lista)
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  // Um update por item (os dados mudam a cada um), em blocos para não abrir 500 requisições de uma vez.
  let marcados = 0
  for (let i = 0; i < parsed.length; i += 20) {
    const resultados = await Promise.all(
      parsed.slice(i, i + 20).map(({ itemId, ...dados }) =>
        supabase
          .from('itens')
          .update({ ...patchACaminho(dados), compra_id: null })
          .eq('id', itemId)
          .eq('user_id', user.id)
          .eq('estado', 'desejo')
          .select('id')
      )
    )
    for (const r of resultados) {
      if (r.error) throw new Error(r.error.message)
      marcados += (r.data ?? []).length
    }
  }
  if (marcados === 0) throw new ErroDeNegocio('Nenhum dos itens selecionados está na lista de desejos.')

  revalidateListagens()
  revalidatePath('/series')
  for (const { itemId } of parsed) revalidatePath(`/item/${itemId}`)
  return marcados
}

export async function marcarACaminhoPorItem(lista: ACaminhoPorItemInput) {
  return executar(() => marcarACaminhoPorItemImpl(lista))
}

const avaliacaoSchema = z.object({
  nota: notaSchema.nullish(),
  critica: z.string().trim().max(2000).nullish(),
  /** "Tem spoiler": borra a crítica e a foto para os amigos (0024). */
  critica_spoiler: z.boolean().optional(),
})
export type AvaliacaoLeitura = { nota?: number | null; critica?: string | null; critica_spoiler?: boolean }

const idsEmLoteSchema = z.array(z.string().uuid()).min(1, 'Selecione ao menos um item').max(500)

/** Remove vários itens (e as capas deles) de uma vez — coleção ou desejos. */
async function removerItensEmLoteImpl(itemIds: string[]) {
  const ids = idsEmLoteSchema.parse(itemIds)
  const supabase = await createClient()

  const { data, error } = await supabase.from('itens').delete().in('id', ids).select('id, capa_url')
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) throw new ErroDeNegocio('Esses itens já não existem.')

  await Promise.all(data.map((i) => removerCapaAntiga(supabase, i.capa_url, null)))

  revalidateListagens()
  revalidatePath('/series')
  for (const id of ids) revalidatePath(`/item/${id}`)
  return data.length
}

export async function removerItensEmLote(itemIds: string[]) {
  return executar(() => removerItensEmLoteImpl(itemIds))
}

/** Marca vários itens comprados como lidos. Só vale para quem está "comprado": desejo ainda não foi lido. */
async function marcarLidoEmLoteImpl(itemIds: string[], avaliacao?: AvaliacaoLeitura, leituraAntiga?: boolean) {
  const semPost = z.boolean().optional().parse(leituraAntiga) === true
  const ids = idsEmLoteSchema.parse(itemIds)
  const av = avaliacaoSchema.parse(avaliacao ?? {})
  const supabase = await createClient()

  // `lido_em` é preenchido pelo trigger `trg_itens_lido_em` (migration 0010) quando o estado vira `lido`.
  // Estado, nota e crítica na mesma escrita: não existe "lido" sem a avaliação que acabou de ser dada.
  const { data, error } = await supabase
    .from('itens')
    .update({
      estado: 'lido',
      ...(av.nota != null && { nota: av.nota }),
      ...(av.critica && { critica: av.critica }),
      ...(av.critica_spoiler && { critica_spoiler: true }),
      ...(semPost && { feed_sem_post: true }),
    })
    .in('id', ids)
    .eq('estado', 'comprado')
    .select('id')
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) throw new ErroDeNegocio('Só itens comprados podem ser marcados como lidos.')
  if (!semPost) await avisarLeituraPorPush(supabase, ids[0])

  revalidateListagens()
  revalidatePath('/series')
  for (const id of ids) revalidatePath(`/item/${id}`)
  return data.length
}

export async function marcarLidoEmLote(itemIds: string[], avaliacao?: AvaliacaoLeitura, leituraAntiga?: boolean) {
  return executar(() => marcarLidoEmLoteImpl(itemIds, avaliacao, leituraAntiga))
}

const itemDoLoteSchema = avaliacaoSchema.extend({
  item_id: z.string().uuid(),
  critica_spoiler: z.boolean().optional(),
})

const loteDeLeiturasSchema = z.object({
  /** Leitura antiga: o lote inteiro fica fora do feed (0047). */
  semPost: z.boolean().optional(),
  data: dataDeLeituraSchema.nullish(),
  itens: z.array(itemDoLoteSchema).min(1, 'Selecione ao menos um volume').max(MAX_VOLUMES_DO_LOTE, `No máximo ${MAX_VOLUMES_DO_LOTE} volumes por vez`),
})

/**
 * "Li hoje": marca vários volumes (de séries diferentes) como lidos de uma vez, cada um com a sua nota e crítica
 * (opcionais), todos com a mesma data. A gravação é UMA função SQL (`itens_marcar_lidos_lote`, migration 0035): se um
 * volume não puder ser marcado, nenhum é. Mesma regra do "Marcar como lido" em lote: só volume comprado.
 */
async function registrarLeiturasEmLoteImpl(input: z.input<typeof loteDeLeiturasSchema>) {
  const { data: dataBruta, itens, semPost } = loteDeLeiturasSchema.parse(input)
  const data = dataBruta ? validarDataDeLeitura(dataBruta, hojeIso(FUSO_DO_APP)) : null
  const supabase = await createClient()

  const { data: r, error } = await supabase.rpc('itens_marcar_lidos_lote', {
    p_data: data,
    p_itens: itens.map((i) => ({
      item_id: i.item_id,
      nota: i.nota ?? null,
      critica: i.critica || null,
      critica_spoiler: i.critica ? (i.critica_spoiler ?? false) : false,
    })),
    ...(semPost && { p_sem_post: true }),
  })
  if (error) lancarErroRpc(error)
  // Spoiler sem crítica é o de quem só anexou foto: a função do banco só grava a marca junto de uma crítica.
  const spoilerSoDaFoto = itens.filter((i) => !i.critica && i.critica_spoiler).map((i) => i.item_id)
  if (spoilerSoDaFoto.length > 0) {
    const { error: erroSpoiler } = await supabase.from('itens').update({ critica_spoiler: true }).in('id', spoilerSoDaFoto)
    if (erroSpoiler) throw new Error(erroSpoiler.message)
  }
  if (!semPost) await avisarLeituraPorPush(supabase, itens[0].item_id)

  revalidateListagens()
  revalidatePath('/series')
  revalidatePath('/ranking')
  revalidatePath('/feed')
  revalidatePath('/diario')
  for (const i of itens) revalidatePath(`/item/${i.item_id}`)
  return { marcados: Number((r as { marcados: number }).marcados) }
}

export async function registrarLeiturasEmLote(input: z.input<typeof loteDeLeiturasSchema>) {
  return executar(() => registrarLeiturasEmLoteImpl(input))
}

const LIMITE_BUSCA_LI_HOJE = 40

/**
 * Volumes para a seleção do "Li hoje": a busca olha o título do volume e o nome da série. Sem termo, devolve a fila de
 * leitura (comprados, mais recentes primeiro). Volume que não pode entrar no lote (desejo, já lido) volta também, depois
 * dos comprados, para a tela dizer por que não dá para marcá-lo. Variantes ficam de fora: dividem o estado com o volume normal.
 */
async function buscarVolumesParaLiHojeImpl(termo: string): Promise<VolumeDoLote[]> {
  const limpo = z.string().trim().max(100).parse(termo ?? '')
  const supabase = await createClient()
  const SELECT = 'id, titulo, estado, numero_volume, capa_url, serie:series(nome)'

  type Linha = {
    id: string
    titulo: string
    estado: VolumeDoLote['estado']
    numero_volume: number | null
    capa_url: string | null
    serie: { nome: string } | { nome: string }[] | null
  }

  let linhas: Linha[]
  if (limpo === '') {
    const { data, error } = await supabase
      .from('itens')
      .select(SELECT)
      .is('variante_de', null)
      .eq('estado', 'comprado')
      .order('created_at', { ascending: false })
      .order('id')
      .limit(LIMITE_BUSCA_LI_HOJE)
    if (error) throw new Error(error.message)
    linhas = (data ?? []) as unknown as Linha[]
  } else {
    const padrao = `%${escaparLike(limpo)}%`
    const { data: series, error: erroSeries } = await supabase.from('series').select('id').ilike('nome', padrao).limit(30)
    if (erroSeries) throw new Error(erroSeries.message)
    const idsDeSeries = (series ?? []).map((x) => x.id as string)
    const [porTitulo, porSerie] = await Promise.all([
      supabase.from('itens').select(SELECT).is('variante_de', null).ilike('titulo', padrao).order('titulo').order('id').limit(LIMITE_BUSCA_LI_HOJE * 2),
      idsDeSeries.length > 0
        ? supabase.from('itens').select(SELECT).is('variante_de', null).in('serie_id', idsDeSeries).order('numero_volume').order('id').limit(LIMITE_BUSCA_LI_HOJE * 2)
        : Promise.resolve({ data: [] as unknown[], error: null }),
    ])
    if (porTitulo.error) throw new Error(porTitulo.error.message)
    if (porSerie.error) throw new Error(porSerie.error.message)
    const vistos = new Set<string>()
    linhas = []
    for (const l of [...((porTitulo.data ?? []) as unknown as Linha[]), ...((porSerie.data ?? []) as unknown as Linha[])]) {
      if (vistos.has(l.id)) continue
      vistos.add(l.id)
      linhas.push(l)
    }
    linhas.sort((a, b) => Number(b.estado === 'comprado') - Number(a.estado === 'comprado'))
    linhas = linhas.slice(0, LIMITE_BUSCA_LI_HOJE)
  }

  const capas = urlsDeCapas(linhas.map((l) => l.capa_url))
  return linhas.map(
    (l): VolumeDoLote => ({
      id: l.id,
      titulo: l.titulo,
      serieNome: (Array.isArray(l.serie) ? l.serie[0]?.nome : l.serie?.nome) ?? null,
      numeroVolume: l.numero_volume === null ? null : Number(l.numero_volume),
      capaUrl: capas.get(l.capa_url ?? '') ?? null,
      estado: l.estado,
    })
  )
}

export async function buscarVolumesParaLiHoje(termo: string) {
  return executar(() => buscarVolumesParaLiHojeImpl(termo))
}

/**
 * Volta itens lidos para "comprado" (marcou lido por engano). Nota e crítica ficam guardadas no item;
 * só a data de leitura é limpa (trigger `trg_itens_lido_em`).
 */
async function desmarcarLidoEmLoteImpl(itemIds: string[]) {
  const ids = idsEmLoteSchema.parse(itemIds)
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('itens')
    .update({ estado: 'comprado' })
    .in('id', ids)
    .eq('estado', 'lido')
    .select('id')
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) throw new ErroDeNegocio('Só itens lidos podem voltar para comprado.')

  revalidateListagens()
  revalidatePath('/series')
  revalidatePath('/ranking')
  for (const id of ids) revalidatePath(`/item/${id}`)
  return data.length
}

export async function desmarcarLidoEmLote(itemIds: string[]) {
  return executar(() => desmarcarLidoEmLoteImpl(itemIds))
}

export type ModoAvaliacaoSerie =
  /** Só a série: nota e crítica gerais, volumes sem nota nova. */
  | 'serie'
  /** Série e volumes lidos sem nota: não toca em volume já avaliado. */
  | 'serie_e_sem_nota'
  /** Série e todos os volumes lidos: a nota dos volumes é substituída (a crítica deles nunca). */
  | 'serie_e_todos'
  /** Sem nota própria: a série passa a valer a média dos volumes (a crítica da série é mantida). */
  | 'media'

const avaliarSerieSchema = z.object({
  serieId: z.string().uuid(),
  modo: z.enum(['serie', 'serie_e_sem_nota', 'serie_e_todos', 'media']),
  nota: notaSchema.nullish(),
  critica: z.string().trim().max(2000).nullish(),
})

/**
 * Avalia a série sem marcar nada como lido (`serie_marcar_lida` com `p_marcar_lidos = false`).
 * A crítica da série só vai para volumes lidos que não têm crítica; nenhuma avaliação individual
 * é sobrescrita, a menos que o usuário escolha `serie_e_todos` (e aí só a nota muda).
 */
async function avaliarSerieImpl(input: {
  serieId: string
  modo: ModoAvaliacaoSerie
  nota?: number | null
  critica?: string | null
}) {
  const { serieId, modo, nota, critica } = avaliarSerieSchema.parse(input)
  const supabase = await createClient()

  if (modo === 'media') {
    const { data: serie, error } = await supabase.from('series').update({ nota: null }).eq('id', serieId).select('id')
    if (error) throw new Error(error.message)
    if (!serie || serie.length === 0) throw new ErroDeNegocio('Série não encontrada.')
    revalidarSerie(serieId)
    return { volumes: 0 }
  }

  const { data, error } = await supabase.rpc('serie_marcar_lida', {
    p_serie: serieId,
    p_nota: nota ?? null,
    // '' limpa a crítica da série; null deixa como está.
    p_critica: critica ?? null,
    p_modo: modo,
    p_marcar_lidos: false,
  })
  if (error) lancarErroRpc(error)

  const r = data as { avaliados: number; snapshot: SnapshotMarcacaoSerie }
  revalidarSerie(serieId, r.snapshot.itens.map((i) => i.id))
  return { volumes: r.avaliados }
}

export async function avaliarSerie(input: {
  serieId: string
  modo: ModoAvaliacaoSerie
  nota?: number | null
  critica?: string | null
}) {
  return executar(() => avaliarSerieImpl(input))
}

export type ModoMarcacaoSerie = 'serie' | 'serie_e_sem_nota' | 'serie_e_todos'

/** Estado anterior dos itens e da série afetados, devolvido por `serie_marcar_lida` para o "Desfazer". */
export type SnapshotMarcacaoSerie = {
  serie: { id: string; nota: number | null; critica: string | null }
  itens: { id: string; estado: 'desejo' | 'comprado' | 'lido'; nota: number | null; critica: string | null; lido_em: string | null }[]
}

export type ResumoMarcacaoSerie = {
  marcados: number
  avaliados: number
  criticas: number
  desejosIgnorados: number
  snapshot: SnapshotMarcacaoSerie
}

const marcarSerieSchema = z.object({
  /** Leitura antiga: os volumes marcados não viram post (0047). */
  semPost: z.boolean().optional(),
  serieId: z.string().uuid(),
  modo: z.enum(['serie', 'serie_e_sem_nota', 'serie_e_todos']).default('serie_e_sem_nota'),
  nota: notaSchema.nullish(),
  critica: z.string().trim().max(2000).nullish(),
})

const snapshotSchema = z.object({
  serie: z.object({
    id: z.string().uuid(),
    nota: z.number().min(0.5).max(5).nullable(),
    critica: z.string().max(2000).nullable(),
  }),
  itens: z
    .array(
      z.object({
        id: z.string().uuid(),
        estado: estadoItemSchema,
        nota: z.number().min(0.5).max(5).nullable(),
        critica: z.string().max(2000).nullable(),
        lido_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      }),
    )
    .max(2000),
})

function revalidarSerie(serieId: string, itemIds: string[] = []) {
  revalidateListagens()
  revalidatePath(`/serie/${serieId}`)
  revalidatePath('/series')
  revalidatePath('/ranking')
  for (const id of itemIds) revalidatePath(`/item/${id}`)
}

/**
 * Marca como lidos os volumes `comprado` da série e aplica nota/crítica (função SQL `serie_marcar_lida`,
 * transacional). Nota e crítica são opcionais ("Pular" só marca). A crítica nunca sobrescreve a de um volume.
 */
async function marcarSerieComoLidaImpl(input: z.input<typeof marcarSerieSchema>): Promise<ResumoMarcacaoSerie> {
  const { serieId, modo, nota, critica, semPost } = marcarSerieSchema.parse(input)
  const supabase = await createClient()

  const { data, error } = await supabase.rpc('serie_marcar_lida', {
    p_serie: serieId,
    p_nota: nota ?? null,
    p_critica: critica || null,
    p_modo: modo,
    p_marcar_lidos: true,
    ...(semPost && { p_sem_post: true }),
  })
  if (error) lancarErroRpc(error)

  const r = data as {
    marcados: number
    avaliados: number
    criticas: number
    desejos_ignorados: number
    snapshot: SnapshotMarcacaoSerie
  }
  if (r.marcados > 0 && !semPost) await avisarLeituraPorPush(supabase, serieId)
  revalidarSerie(serieId, r.snapshot.itens.map((i) => i.id))
  return {
    marcados: r.marcados,
    avaliados: r.avaliados,
    criticas: r.criticas,
    desejosIgnorados: r.desejos_ignorados,
    snapshot: r.snapshot,
  }
}

export async function marcarSerieComoLida(input: z.input<typeof marcarSerieSchema>) {
  return executar(() => marcarSerieComoLidaImpl(input))
}

/** Desfaz `marcarSerieComoLida`: restaura estado, nota, crítica e `lido_em` dos itens e a avaliação da série. */
async function desfazerMarcacaoSerieImpl(snapshotBruto: SnapshotMarcacaoSerie) {
  const snapshot = snapshotSchema.parse(snapshotBruto)
  const supabase = await createClient()

  const { data, error } = await supabase.rpc('serie_desfazer_marcacao', {
    p_serie: snapshot.serie.id,
    p_snapshot: snapshot,
  })
  if (error) lancarErroRpc(error)

  revalidarSerie(snapshot.serie.id, snapshot.itens.map((i) => i.id))
  return data as number
}

export async function desfazerMarcacaoSerie(snapshot: SnapshotMarcacaoSerie) {
  return executar(() => desfazerMarcacaoSerieImpl(snapshot))
}

export type ResumoCriacaoVolumes = {
  /** Título e tipo voltam junto para a busca de capa do lote não ter que reconstruí-los. */
  criados: { id: string; titulo: string; tipo: TipoObra }[]
  /** Números que já existiam na série e foram pulados. */
  ignorados: number[]
}

/**
 * Cria de uma vez os volumes de uma série ("comprei do 1 ao 3 e do 5 ao 7").
 *
 * A checagem de número repetido roda aqui, e não por constraint, pelo motivo
 * registrado na migration 0004: não existe `unique (serie_id, numero_volume)` —
 * `numero_volume` é numeric e nullable de propósito (séries não numeradas e
 * edições 1.5). Em série numerada, repetir é erro; sem numeração, é só ruído e
 * o volume repetido é pulado.
 */
async function criarVolumesEmLoteImpl(input: CriarVolumesInput): Promise<ResumoCriacaoVolumes> {
  const parsed = criarVolumesInputSchema.parse(input)
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  // A trava por série, a checagem de repetidos e a criação (itens + tags) acontecem no banco, numa
  // transação: duas abas/retries ao mesmo tempo não geram volumes duplicados nem item sem tag.
  const { data, error } = await supabase.rpc('volumes_criar_em_lote', {
    p_serie: parsed.serieId,
    p_numeros: parsed.numeros,
    p_dados: {
      estado: parsed.estado,
      prioridade: parsed.prioridade,
      preco: parsed.preco ?? null,
      loja: parsed.loja || null,
      data_aquisicao: parsed.data_aquisicao || null,
    },
    p_tag_ids: parsed.tagIds,
  })
  if (error) lancarErroRpc(error)

  const resumo = data as { criados: ResumoCriacaoVolumes['criados']; ignorados: number[] }
  if (parsed.estado === 'lido' && resumo.criados.length > 0) await avisarLeituraPorPush(supabase, resumo.criados[0].id)

  revalidateListagens()
  revalidatePath('/series')
  revalidatePath(`/serie/${parsed.serieId}`)
  return { criados: resumo.criados, ignorados: resumo.ignorados.map(Number).sort((a, b) => a - b) }
}

export async function criarVolumesEmLote(input: CriarVolumesInput) {
  return executar(() => criarVolumesEmLoteImpl(input))
}

/** Upload manual de capa (fallback normal — cobertura de edição BR é irregular). */
async function uploadCapaManualImpl(itemId: string, formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) {
    throw new ErroDeNegocio('Arquivo inválido')
  }
  if (!EXT_POR_MIME[file.type]) {
    throw new ErroDeNegocio('Envie uma imagem JPEG, PNG ou WebP')
  }
  if (file.size > LIMITE_CAPA_BYTES) {
    throw new ErroDeNegocio('A imagem passa de 5 MB')
  }

  const ext = EXT_POR_MIME[file.type]
  const path = novoCaminhoDeCapa(user.id, itemId, ext)

  const { data: atual } = await supabase.from('itens').select('capa_url').eq('id', itemId).maybeSingle()
  if (!atual) throw new ErroDeNegocio('Item não encontrado')

  // Opt-in "Contribuir com as capas que eu enviar": a foto (sem metadados) vai para o catálogo público e o
  // item aponta para ela. Sem opt-in, ou se a publicação falhar, segue o caminho privado de sempre.
  if (await usuarioContribuiCapas(supabase, user.id)) {
    const publica = await aplicarFotoDoUsuario(supabase, itemId, new Uint8Array(await file.arrayBuffer()))
    if (publica) {
      await removerCapaAntiga(supabase, atual.capa_url, publica)
      revalidateListagens(itemId)
      return
    }
  }

  const { error: uploadError } = await supabase.storage
    .from('capas')
    .upload(path, file, { contentType: file.type })
  if (uploadError) throw new Error(uploadError.message)

  const { error: updateError } = await supabase
    .from('itens')
    .update({ capa_url: path, capa_origem: 'foto', capa_catalogo_id: null })
    .eq('id', itemId)
  if (updateError) throw new Error(updateError.message)
  await removerCapaAntiga(supabase, atual.capa_url, path)

  revalidateListagens(itemId)
}

export async function uploadCapaManual(itemId: string, formData: FormData) {
  return executar(() => uploadCapaManualImpl(itemId, formData))
}

/** Aplica a capa que o usuário escolheu na grade de candidatos (busca automática, Fase 2). */
async function aplicarCapaEscolhidaImpl(itemId: string, candidatoBruto: CandidatoCapa) {
  const id = z.string().uuid().parse(itemId)
  const candidato = candidatoCapaSchema.parse(candidatoBruto)
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  // Dono do item conferido ANTES de baixar qualquer coisa (a RLS filtra por user_id).
  const { data: existente, error: erroItem } = await supabase
    .from('itens')
    .select('id')
    .eq('id', id)
    .maybeSingle()
  if (erroItem) throw new Error(erroItem.message)
  if (!existente) throw new ErroDeNegocio('Item não encontrado')

  const { data: anterior } = await supabase.from('itens').select('capa_url').eq('id', id).maybeSingle()

  // Capa que outro colecionador já publicou: só aponta o item para ela (a função confere dono e se não foi ocultada).
  if (candidato.provedor === 'comunidade') {
    if (!candidato.ref) throw new ErroDeNegocio('Capa da comunidade inválida')
    const { data: caminho, error: erroAplicar } = await supabase.rpc('capa_catalogo_aplicar', { p_item: id, p_capa: candidato.ref })
    if (erroAplicar) {
      if (erroAplicar.message === 'capa_indisponivel') throw new ErroDeNegocio('Esta capa não está mais disponível.')
      lancarErroRpc(erroAplicar)
    }
    await removerCapaAntiga(supabase, anterior?.capa_url, `pub/${caminho as string}`)
    revalidateListagens(itemId)
    return
  }

  // Baixa, publica no catálogo compartilhado e aponta o item para ela (sem cópia própria).
  const path = await aplicarCapaDeApi(supabase, id, candidato.url)
  if (!path) throw new ErroDeNegocio('Não foi possível baixar essa imagem')

  const { data: item, error } = await supabase
    .from('itens')
    .select('titulo, numero_volume, serie:series(id, nome)')
    .eq('id', id)
    .single<{ titulo: string; numero_volume: number | null; serie: { id: string; nome: string } | null }>()
  if (error) throw new Error(error.message)

  await removerCapaAntiga(supabase, anterior?.capa_url, path)

  // Grava o que funcionou nesta série — o próximo volume reaproveita em vez de buscar do zero.
  if (item?.serie) {
    const termo = normalizarTermoBusca(item.titulo, item.serie.nome, item.numero_volume)
    await supabase
      .from('series')
      .update({
        busca_termo: termo.termo,
        busca_provedor: candidato.provedor,
        busca_ref: candidato.ref ?? null,
        busca_atualizado_em: new Date().toISOString(),
      })
      .eq('id', item.serie.id)
    // ...e conta uma confirmação na memória compartilhada, para o próximo colecionador da mesma série pular a resolução.
    const chaves = await chavesDoItem(supabase, id)
    await registrarMemoriaGlobal(supabase, chaves?.serieChave ?? null, termo.termo, candidato.provedor, candidato.ref ?? null)
  }

  revalidateListagens(itemId)
}

export async function aplicarCapaEscolhida(itemId: string, candidatoBruto: CandidatoCapa) {
  return executar(() => aplicarCapaEscolhidaImpl(itemId, candidatoBruto))
}

/**
 * "Capa errada ou imprópria": uma denúncia por pessoa; na terceira a capa sai das sugestões até alguém
 * revisar no Supabase. Quem já usa a capa continua vendo a sua. Devolve true se a capa foi ocultada.
 */
async function denunciarCapaImpl(capaId: string) {
  const id = z.string().uuid().parse(capaId)
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('capa_denunciar', { p_capa: id })
  if (error) lancarErroRpc(error)
  return data === true
}

export async function denunciarCapa(capaId: string) {
  return executar(() => denunciarCapaImpl(capaId))
}

// ---------------------------------------------------------------------------------------------
// Capa variante (0017 + 0041): exemplares do mesmo volume. Vincular sem escolher direção (o banco decide quem
// fica principal), desvincular e buscar o outro exemplar.
// ---------------------------------------------------------------------------------------------

export type CandidatoVariante = {
  id: string
  titulo: string
  numero_volume: number | null
  serie_nome: string | null
  capa_url: string | null
  /** Capa variante (0041): só para o rótulo. */
  capa_variante?: boolean
}

/** Principais de grupo (ou itens soltos) da coleção cujo título casa com o termo — para o "mesmo volume que...". */
async function buscarPrincipaisDeVarianteImpl(termo: string, excluirId?: string | null) {
  const limpo = z.string().trim().max(100).parse(termo)
  const excluir = excluirId ? z.string().uuid().parse(excluirId) : null
  if (limpo.length < 2) return [] as CandidatoVariante[]
  const supabase = await createClient()
  let q = supabase
    .from('itens')
    .select('id, titulo, numero_volume, capa_url, capa_variante, serie:series(nome)')
    .is('variante_de', null)
    .ilike('titulo', `%${escaparLike(limpo)}%`)
    .order('titulo')
    .order('id')
    .limit(15)
  if (excluir) q = q.neq('id', excluir)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const linhas = (data ?? []) as unknown as {
    id: string
    titulo: string
    numero_volume: number | null
    capa_url: string | null
    capa_variante: boolean | null
    serie: { nome: string } | { nome: string }[] | null
  }[]
  const capas = urlsDeCapas(linhas.map((l) => l.capa_url))
  return linhas.map(
    (l): CandidatoVariante => ({
      id: l.id,
      titulo: l.titulo,
      numero_volume: l.numero_volume === null ? null : Number(l.numero_volume),
      serie_nome: (Array.isArray(l.serie) ? l.serie[0]?.nome : l.serie?.nome) ?? null,
      capa_url: capas.get(l.capa_url ?? '') ?? null,
      capa_variante: l.capa_variante === true,
    })
  )
}

export async function buscarPrincipaisDeVariante(termo: string, excluirId?: string | null) {
  return executar(() => buscarPrincipaisDeVarianteImpl(termo, excluirId))
}

/** Vincula o item ao volume normal (ou desvincula com `null`). A herança de nota/lido fica no banco. */
async function definirVarianteImpl(itemId: string, principalId: string | null) {
  const item = z.string().uuid().parse(itemId)
  const principal = principalId === null ? null : z.string().uuid().parse(principalId)
  const supabase = await createClient()
  const { error } = await supabase.rpc('item_definir_variante', { p_item: item, p_principal: principal })
  if (error) lancarErroRpc(error)
  revalidateListagens(item)
  if (principal) revalidatePath(`/item/${principal}`)
  revalidatePath('/ranking')
  revalidatePath('/series')
}

export async function definirVariante(itemId: string, principalId: string | null) {
  return executar(() => definirVarianteImpl(itemId, principalId))
}

/** O que acontece ao ligar dois exemplares (0041): quem fica principal e o que quem entra no grupo perde. */
export type PlanoDoVinculo = {
  principalId: string
  /** Null quando os dois já estão no mesmo grupo. */
  entranteId: string | null
  leituras: number
  favorito: boolean
  perdeHistorico: boolean
}

async function planoDoVinculoImpl(itemId: string, outroId: string): Promise<PlanoDoVinculo> {
  const item = z.string().uuid().parse(itemId)
  const outro = z.string().uuid().parse(outroId)
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('item_vinculo_plano', { p_item: item, p_outro: outro })
  if (error) lancarErroRpc(error)
  const linha = (Array.isArray(data) ? data[0] : data) as {
    principal: string
    entrante: string | null
    leituras: number
    favorito: boolean
    perde_historico: boolean
  }
  return {
    principalId: linha.principal,
    entranteId: linha.entrante,
    leituras: Number(linha.leituras ?? 0),
    favorito: linha.favorito === true,
    perdeHistorico: linha.perde_historico === true,
  }
}

export async function planoDoVinculo(itemId: string, outroId: string) {
  return executar(() => planoDoVinculoImpl(itemId, outroId))
}

/**
 * Liga dois exemplares do mesmo volume. Quem já estava na coleção continua principal; quem chega entra no grupo.
 * `descartar` confirma a perda das leituras/favorito de quem entra (o banco recusa sem ela).
 */
async function vincularExemplarImpl(itemId: string, outroId: string, descartar: boolean) {
  const item = z.string().uuid().parse(itemId)
  const outro = z.string().uuid().parse(outroId)
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('item_vincular_exemplar', { p_item: item, p_outro: outro, p_descartar: descartar === true })
  if (error) lancarErroRpc(error)
  revalidateListagens(item)
  revalidatePath(`/item/${outro}`)
  revalidatePath('/ranking')
  revalidatePath('/series')
  revalidatePath('/feed')
  return data as string
}

export async function vincularExemplar(itemId: string, outroId: string, descartar = false) {
  return executar(() => vincularExemplarImpl(itemId, outroId, descartar))
}

// ---------------------------------------------------------------------------------------------
// Mesma obra em outras edições (0042): idioma, formato. Cada edição segue um volume completo; só fica ligada.
// ---------------------------------------------------------------------------------------------

async function definirMesmaObraImpl(itemId: string, outroId: string) {
  const item = z.string().uuid().parse(itemId)
  const outro = z.string().uuid().parse(outroId)
  const supabase = await createClient()
  const { error } = await supabase.rpc('item_definir_mesma_obra', { p_item: item, p_outro: outro })
  if (error) lancarErroRpc(error)
  revalidatePath(`/item/${item}`)
  revalidatePath(`/item/${outro}`)
}

export async function definirMesmaObra(itemId: string, outroId: string) {
  return executar(() => definirMesmaObraImpl(itemId, outroId))
}

async function sairDaObraImpl(itemId: string) {
  const item = z.string().uuid().parse(itemId)
  const supabase = await createClient()
  const { error } = await supabase.rpc('item_sair_da_obra', { p_item: item })
  if (error) lancarErroRpc(error)
  revalidatePath(`/item/${item}`)
}

export async function sairDaObra(itemId: string) {
  return executar(() => sairDaObraImpl(itemId))
}

/** Marca (ou desmarca) o volume como o melhor da série. Trocar de volume desmarca o anterior no banco (0030). */
async function definirMelhorDaSerieImpl(itemId: string, marcar: boolean) {
  const item = z.string().uuid().parse(itemId)
  const supabase = await createClient()
  const { data: antes } = await supabase.from('itens').select('serie_id').eq('id', item).maybeSingle()
  const { error } = await supabase.rpc('item_melhor_da_serie_definir', { p_item: item, p_marcar: marcar })
  if (error) lancarErroRpc(error)
  revalidatePath(`/item/${item}`)
  if (antes?.serie_id) revalidatePath(`/serie/${antes.serie_id}`)
  revalidatePath('/ranking')
  revalidatePath('/series')
}

export async function definirMelhorDaSerie(itemId: string, marcar: boolean) {
  return executar(() => definirMelhorDaSerieImpl(itemId, marcar))
}
