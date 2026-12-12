import type { SupabaseClient } from '@supabase/supabase-js'
import type { EstadoItem, ItemComRelacoes, Tag, TipoObra, TipoTag } from '@/lib/types'
import { lerTodasAsLinhas, TAMANHO_PAGINA } from '@/lib/paginar'
import { escaparLike } from '@/lib/like'
import {
  anosDeLeitura,
  filtrarSemNota,
  histogramaDeNotas,
  ordenarRanking,
  type BarraDoHistograma,
  type FiltrosRanking,
  type LinhaDoRanking,
} from '@/lib/ranking'

const ITEM_SELECT =
  '*, serie:series(id, nome, tipo, em_publicacao, tem_numeracao, serie_tags(tags(id, nome, tipo, cor, user_id, created_at))), item_tags(tags(id, nome, tipo, cor, user_id, created_at))'

type RawItemRow = {
  id: string
  user_id: string
  serie_id: string | null
  titulo: string
  numero_volume: number | null
  tipo: TipoObra
  isbn: string | null
  estado: EstadoItem
  prioridade: number
  capa_url: string | null
  capa_origem: 'api' | 'foto' | 'nenhuma'
  capa_catalogo_id: string | null
  preco: number | null
  loja: string | null
  data_aquisicao: string | null
  nota: number | null
  critica: string | null
  lido_em: string | null
  critica_privada: boolean
  critica_spoiler: boolean
  melhor_da_serie: boolean
  variante_de: string | null
  capa_variante: boolean
  capa_variante_nome: string | null
  obra_grupo: string | null
  pedido_em: string | null
  previsao_chegada: string | null
  compra_id: string | null
  created_at: string
  updated_at: string
  serie: {
    id: string
    nome: string
    tipo: TipoObra
    em_publicacao: boolean
    tem_numeracao: boolean
    serie_tags: { tags: Tag | null }[] | null
  } | null
  item_tags: { tags: Tag | null }[] | null
}

function toItemComRelacoes(row: RawItemRow): ItemComRelacoes {
  const tagsDaSerie = (row.serie?.serie_tags ?? []).map((st) => st.tags).filter((t): t is Tag => Boolean(t))
  const tagsDoItem = (row.item_tags ?? []).map((it) => it.tags).filter((t): t is Tag => Boolean(t))
  const map = new Map<string, Tag>()
  for (const tag of [...tagsDoItem, ...tagsDaSerie]) map.set(tag.id, tag)

  return {
    ...row,
    serie: row.serie
      ? {
          id: row.serie.id,
          nome: row.serie.nome,
          tipo: row.serie.tipo,
          // `Boolean(...)` porque a coluna é nova: numa base sem a migration vem undefined.
          tem_numeracao: Boolean(row.serie.tem_numeracao),
        }
      : null,
    tagsItem: tagsDoItem,
    tagsSerie: tagsDaSerie,
    tagsEfetivas: Array.from(map.values()),
  }
}

export type FiltrosItens = {
  estado?: EstadoItem
  /** Recorte dos desejos "a caminho" (0038, `pedido_em` preenchido): true = só eles, false = sem eles, ausente = tanto faz. */
  aCaminho?: boolean
  tipo?: TipoObra
  serieId?: string
  busca?: string
  semCapa?: boolean
  /** Para cada tipo com ids preenchidos: item precisa ter PELO MENOS UMA dessas tags (OR dentro do tipo).
   *  Entre tipos diferentes, todos os filtros preenchidos precisam ser satisfeitos (AND entre tipos). */
  tagsPorTipo?: Partial<Record<TipoTag, string[]>>
}

export async function listarItens(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  filtros: FiltrosItens = {},
  orderBy: { column: string; ascending?: boolean } = { column: 'created_at', ascending: false }
): Promise<ItemComRelacoes[]> {
  // `id` desempata a ordenação: sem isso, `.range()` pode repetir/perder linhas entre páginas.
  const data = await lerTodasAsLinhas((de, ate) => {
    let query = supabase
      .from('itens')
      .select(ITEM_SELECT)
      .order(orderBy.column, { ascending: orderBy.ascending ?? false })
      .order('id')

    if (filtros.estado) query = query.eq('estado', filtros.estado)
    if (filtros.aCaminho === true) query = query.not('pedido_em', 'is', null)
    if (filtros.aCaminho === false) query = query.is('pedido_em', null)
    if (filtros.tipo) query = query.eq('tipo', filtros.tipo)
    if (filtros.serieId) query = query.eq('serie_id', filtros.serieId)
    if (filtros.busca) query = query.ilike('titulo', `%${escaparLike(filtros.busca)}%`)
    if (filtros.semCapa) query = query.is('capa_url', null)

    return query.range(de, ate)
  })

  let itens = (data as unknown as RawItemRow[]).map(toItemComRelacoes)

  if (filtros.tagsPorTipo) {
    for (const ids of Object.values(filtros.tagsPorTipo)) {
      if (!ids || ids.length === 0) continue
      const idSet = new Set(ids)
      itens = itens.filter((i) => i.tagsEfetivas.some((t) => idSet.has(t.id)))
    }
  }

  return itens
}

/** O que um card de item precisa — sem tags, observações, preço etc. (o payload da lista era 1,1 MB). */
export type ItemDeLista = Pick<
  ItemComRelacoes,
  'id' | 'titulo' | 'estado' | 'prioridade' | 'preco' | 'numero_volume' | 'capa_url' | 'serie' | 'variante_de' | 'capa_variante' | 'capa_variante_nome' | 'pedido_em' | 'previsao_chegada' | 'loja' | 'compra_id'
>

const CARD_SELECT =
  'id, titulo, estado, prioridade, preco, numero_volume, capa_url, variante_de, capa_variante, capa_variante_nome, pedido_em, previsao_chegada, loja, compra_id, serie:series(id, nome, tipo, tem_numeracao)'

/** Itens por chamada no `.in('id', …)` — URL do PostgREST tem limite de tamanho. */
const IDS_POR_CONSULTA = 100

type FiltroBase = Omit<FiltrosItens, 'tagsPorTipo'>

// O builder do PostgREST tem um tipo genérico enorme (estoura o compilador ao encadear); aqui só se aplicam filtros.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function aplicarFiltros(query: any, f: FiltroBase): any {
  let q = query
  if (f.estado) q = q.eq('estado', f.estado)
  if (f.aCaminho === true) q = q.not('pedido_em', 'is', null)
  if (f.aCaminho === false) q = q.is('pedido_em', null)
  if (f.tipo) q = q.eq('tipo', f.tipo)
  if (f.serieId) q = q.eq('serie_id', f.serieId)
  if (f.busca) q = q.ilike('titulo', `%${escaparLike(f.busca)}%`)
  if (f.semCapa) q = q.is('capa_url', null)
  return q
}

/**
 * Uma "página" da lista: os primeiros `limite` itens (a tela pede mais com "carregar mais"),
 * só com os campos do card, e o total que casa com os filtros.
 *
 * Sem filtro de tag a paginação é no banco. Com filtro de tag (as tags do item MAIS as da série),
 * primeiro descobre-se quais itens casam — varrendo só `id`, `serie_id` e `item_tags` — e só
 * depois buscam-se os cards desses ids.
 */
export async function listarItensPagina(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  filtros: FiltrosItens = {},
  orderBy: { column: string; ascending?: boolean } = { column: 'created_at', ascending: false },
  limite = 60
): Promise<{ itens: ItemDeLista[]; total: number }> {
  const ascending = orderBy.ascending ?? false
  const grupos = Object.values(filtros.tagsPorTipo ?? {}).filter(
    (ids): ids is string[] => Array.isArray(ids) && ids.length > 0
  )

  if (grupos.length === 0) {
    // O PostgREST devolve no máximo 1000 linhas por consulta; acima disso busca em blocos.
    const itens: ItemDeLista[] = []
    let total = 0
    for (let de = 0; de < limite; de += TAMANHO_PAGINA) {
      const ate = Math.min(de + TAMANHO_PAGINA, limite) - 1
      const { data, error, count } = await aplicarFiltros(
        supabase.from('itens').select(CARD_SELECT, { count: 'exact' }),
        filtros
      )
        .order(orderBy.column, { ascending })
        .order('id')
        .range(de, ate)
      if (error) throw new Error(error.message)
      total = count ?? 0
      itens.push(...((data ?? []) as unknown as ItemDeLista[]))
      if ((data ?? []).length < ate - de + 1) break
    }
    return { itens, total }
  }

  const [candidatos, vinculosDeSerie] = await Promise.all([
    lerTodasAsLinhas<{ id: string; serie_id: string | null; item_tags: { tag_id: string }[] | null }>((de, ate) =>
      aplicarFiltros(supabase.from('itens').select('id, serie_id, item_tags(tag_id)'), filtros)
        .order(orderBy.column, { ascending })
        .order('id')
        .range(de, ate)
    ),
    lerTodasAsLinhas<{ serie_id: string; tag_id: string }>((de, ate) =>
      supabase.from('serie_tags').select('serie_id, tag_id').order('serie_id').order('tag_id').range(de, ate)
    ),
  ])

  const tagsDaSerie = new Map<string, Set<string>>()
  for (const { serie_id, tag_id } of vinculosDeSerie) {
    const atual = tagsDaSerie.get(serie_id) ?? new Set<string>()
    atual.add(tag_id)
    tagsDaSerie.set(serie_id, atual)
  }

  const casam = candidatos.filter((c) => {
    const efetivas = new Set((c.item_tags ?? []).map((t) => t.tag_id))
    if (c.serie_id) for (const t of tagsDaSerie.get(c.serie_id) ?? []) efetivas.add(t)
    return grupos.every((grupo) => grupo.some((id) => efetivas.has(id)))
  })

  const idsDaPagina = casam.slice(0, limite).map((c) => c.id)
  const blocos: string[][] = []
  for (let i = 0; i < idsDaPagina.length; i += IDS_POR_CONSULTA) blocos.push(idsDaPagina.slice(i, i + IDS_POR_CONSULTA))
  const respostas = await Promise.all(
    blocos.map((ids) => supabase.from('itens').select(CARD_SELECT).in('id', ids))
  )
  const porId = new Map<string, ItemDeLista>()
  for (const { data, error } of respostas) {
    if (error) throw new Error(error.message)
    for (const item of (data ?? []) as unknown as ItemDeLista[]) porId.set(item.id, item)
  }

  return {
    itens: idsDaPagina.map((id) => porId.get(id)).filter((i): i is ItemDeLista => Boolean(i)),
    total: casam.length,
  }
}

export async function listarItem(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  id: string
): Promise<ItemComRelacoes | null> {
  const { data, error } = await supabase.from('itens').select(ITEM_SELECT).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  return toItemComRelacoes(data as unknown as RawItemRow)
}

export type ItemRecente = ItemDeLista & { created_at: string }

export async function listarUltimosItens(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  limite = 5
): Promise<ItemRecente[]> {
  const { data, error } = await supabase
    .from('itens')
    .select(`${CARD_SELECT}, created_at`)
    .order('created_at', { ascending: false })
    .limit(limite)

  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as ItemRecente[]
}

/** Itens comprados e ainda não lidos, mais recentes primeiro — o carrossel "Na fila de leitura". */
export async function listarFilaDeLeitura(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  limite = 8
): Promise<ItemDeLista[]> {
  const { data, error } = await supabase
    .from('itens')
    .select(CARD_SELECT)
    .eq('estado', 'comprado')
    .order('created_at', { ascending: false })
    .limit(limite)

  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as ItemDeLista[]
}

export type SerieComFuros = {
  id: string
  nome: string
  tipo: TipoObra
  faltantes: number[]
}

/**
 * Séries do usuário que têm furos (volumes faltantes), para o atalho "o que comprar a seguir" do
 * dashboard. O cálculo roda no banco (`series_com_resumo`, migration 0007) com a mesma regra de
 * `calcularVolumesFaltantes`; só as séries com furo voltam para o app, as com menos furos primeiro.
 */
export async function listarSeriesComFuros(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  limite = 5
): Promise<SerieComFuros[]> {
  const { data, error } = await supabase.rpc('series_com_resumo', { p_padrao: null })
  if (error) throw new Error(error.message)

  return ((data ?? []) as (SerieComFuros & { completa: boolean })[])
    .filter((s) => s.faltantes.length > 0)
    .sort((a, b) => a.faltantes.length - b.faltantes.length)
    .slice(0, limite)
    .map(({ id, nome, tipo, faltantes }) => ({ id, nome, tipo, faltantes }))
}

export type ItemDoRanking = ItemDeLista & { nota: number; critica: string | null; critica_spoiler: boolean; melhor_da_serie: boolean }

export type ResumoDoRanking = {
  /** Lidos com nota (os que entram no ranking). */
  avaliados: number
  /** Lidos ainda sem nota — o lembrete "falta avaliar". */
  semNota: number
  /** Média das notas, ou `null` sem nenhuma avaliação. */
  media: number | null
}

type LinhaCrua = {
  id: string
  titulo: string
  nota: number | string | null
  critica: string | null
  critica_spoiler: boolean
  melhor_da_serie: boolean
  lido_em: string | null
  updated_at: string
  numero_volume: number | null
  capa_url: string | null
  estado: EstadoItem
  prioridade: number
  preco: number | null
  variante_de: string | null
  capa_variante: boolean
  capa_variante_nome: string | null
  serie_id: string | null
  serie: { id: string; nome: string; tipo: TipoObra; tem_numeracao: boolean; serie_tags: { tag_id: string }[] | null } | null
  item_tags: { tag_id: string }[] | null
}

const RANKING_SELECT =
  'id, titulo, estado, prioridade, preco, numero_volume, capa_url, variante_de, capa_variante, capa_variante_nome, nota, critica, critica_spoiler, melhor_da_serie, lido_em, updated_at, serie_id, serie:series(id, nome, tipo, tem_numeracao, serie_tags(tag_id)), item_tags(tag_id)'

export type ResultadoDoRanking = {
  /** A página pedida, já filtrada e ordenada. */
  itens: ItemDoRanking[]
  /** Quantos itens passam em TODOS os filtros (total da paginação). */
  total: number
  /** Resumo do recorte (filtros menos a nota clicada); `semNota` é do tipo escolhido. */
  resumo: ResumoDoRanking
  histograma: BarraDoHistograma[]
  /** Anos em que houve leitura avaliada (para o seletor de período). */
  anos: number[]
}

/**
 * Ranking de lidos por nota, com ordenação e filtros (período, tag, série, crítica, nota).
 * Traz uma linha leve de cada lido avaliado e filtra/ordena em memória (mesma abordagem do filtro de
 * tag da Coleção: a tag vale para o item OU para a série), porque o ranking é de uma só pessoa.
 * Variante compartilha a nota do principal: conta uma vez.
 */
export async function listarRanking(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  filtros: FiltrosRanking,
  limite: number,
  hoje: Date = new Date()
): Promise<ResultadoDoRanking> {
  const linhasCruas = await lerTodasAsLinhas<LinhaCrua>((de, ate) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = supabase
      .from('itens')
      .select(RANKING_SELECT)
      .eq('estado', 'lido')
      .is('variante_de', null)
      .order('id')
    if (filtros.tipo) q = q.eq('tipo', filtros.tipo)
    return q.range(de, ate)
  })

  const avaliadas = linhasCruas.filter((l) => l.nota !== null)
  const linhas: LinhaDoRanking[] = avaliadas.map((l) => ({
    id: l.id,
    titulo: l.titulo,
    nota: Number(l.nota),
    critica: l.critica,
    lido_em: l.lido_em,
    updated_at: l.updated_at,
    numero_volume: l.numero_volume,
    serie_id: l.serie_id,
    serie_nome: l.serie?.nome ?? null,
    melhor_da_serie: l.melhor_da_serie === true,
    tagIds: [...(l.item_tags ?? []), ...(l.serie?.serie_tags ?? [])].map((t) => t.tag_id),
  }))

  const recorte = filtrarSemNota(linhas, filtros, hoje)
  const passam = filtros.nota === undefined ? recorte : recorte.filter((l) => l.nota === filtros.nota)
  const ordenadas = ordenarRanking(passam, filtros.ordem)

  const porId = new Map(avaliadas.map((l) => [l.id, l]))
  const itens = ordenadas.slice(0, limite).map((l) => {
    const c = porId.get(l.id)!
    return {
      id: c.id,
      titulo: c.titulo,
      estado: c.estado,
      prioridade: c.prioridade,
      preco: c.preco,
      numero_volume: c.numero_volume,
      capa_url: c.capa_url,
      variante_de: c.variante_de,
      capa_variante: c.capa_variante === true,
      capa_variante_nome: c.capa_variante_nome ?? null,
      serie: c.serie ? { id: c.serie.id, nome: c.serie.nome, tipo: c.serie.tipo, tem_numeracao: c.serie.tem_numeracao } : null,
      nota: l.nota,
      critica: l.critica,
      critica_spoiler: c.critica_spoiler === true,
      melhor_da_serie: c.melhor_da_serie === true,
    } as unknown as ItemDoRanking
  })

  const notas = recorte.map((l) => l.nota)
  return {
    itens,
    total: passam.length,
    resumo: {
      avaliados: recorte.length,
      semNota: linhasCruas.length - avaliadas.length,
      media: notas.length > 0 ? notas.reduce((a, b) => a + b, 0) / notas.length : null,
    },
    histograma: histogramaDeNotas(recorte),
    anos: anosDeLeitura(linhas),
  }
}
