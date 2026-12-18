/** Lista da Coleção e dos Desejos: ordenação (`?ordem=`), contagem por opção dos filtros e a página de cards. */

import type { SupabaseClient } from '@supabase/supabase-js'
import { estadoDoFiltro, filtrarCandidatos } from '@/lib/busca-colecao'
import {
  carregarCandidatosDaColecao,
  listarCardsPorIds,
  type CandidatoDaColecao,
  type FiltrosItens,
  type ItemDeLista,
} from '@/lib/queries'
import { TIPOS_TAG_DEDICADOS } from '@/lib/tags-por-tipo'
import type { EstadoItem, TipoTag } from '@/lib/types'

export type OrdemColecao = 'recentes' | 'antigos' | 'titulo' | 'serie' | 'nota'

export const ORDENS_COLECAO: { valor: OrdemColecao; label: string }[] = [
  { valor: 'recentes', label: 'Mais recentes' },
  { valor: 'antigos', label: 'Mais antigos' },
  { valor: 'titulo', label: 'Título (A–Z)' },
  { valor: 'serie', label: 'Série e volume' },
  { valor: 'nota', label: 'Melhor nota' },
]

/** `?ordem=` da Coleção; qualquer valor desconhecido vale "mais recentes". */
export function lerOrdemColecao(valor: string | undefined): OrdemColecao {
  return ORDENS_COLECAO.find((o) => o.valor === valor)?.valor ?? 'recentes'
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Nulos sempre depois, qualquer que seja o sentido. */
function comNuloNoFim<T>(a: T | null, b: T | null, comparar: (x: T, y: T) => number): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return comparar(a, b)
}

type Ordenavel = Pick<CandidatoDaColecao, 'id' | 'titulo' | 'serieNome' | 'numero_volume' | 'nota' | 'created_at'>

export function ordenarColecao<T extends Ordenavel>(itens: T[], ordem: OrdemColecao): T[] {
  const recentes = (a: T, b: T) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)
  const porNumero = (a: T, b: T) => comNuloNoFim(a.numero_volume, b.numero_volume, (x, y) => x - y)
  const comparar: Record<OrdemColecao, (a: T, b: T) => number> = {
    recentes,
    antigos: (a, b) => -recentes(a, b),
    titulo: (a, b) => collator.compare(a.titulo, b.titulo) || porNumero(a, b) || recentes(a, b),
    serie: (a, b) => comNuloNoFim(a.serieNome, b.serieNome, collator.compare) || porNumero(a, b) || collator.compare(a.titulo, b.titulo) || recentes(a, b),
    nota: (a, b) => comNuloNoFim(a.nota, b.nota, (x, y) => y - x) || recentes(a, b),
  }
  return [...itens].sort(comparar[ordem])
}

/** param da URL -> id da opção -> quantos itens. "Sem capa" e "Sem ISBN" usam a opção `sem`. */
export type Contagens = Record<string, Record<string, number>>

function somar(destino: Record<string, number>, id: string) {
  destino[id] = (destino[id] ?? 0) + 1
}

/**
 * Quantos itens cada opção traria: cada filtro é contado com todos os OUTROS aplicados (senão, marcar uma editora
 * zeraria as demais). Tipo de tag em modo "todas" conta com a própria seleção, porque marcar mais uma estreita a lista.
 */
export function contarPorOpcao(candidatos: CandidatoDaColecao[], filtros: FiltrosItens): Contagens {
  const contagens: Contagens = {}

  const estado: Record<string, number> = (contagens.estado = {})
  for (const c of filtrarCandidatos(candidatos, { ...filtros, estado: undefined, estados: undefined, aCaminho: undefined })) somar(estado, estadoDoFiltro(c))

  const serie: Record<string, number> = (contagens.serie = {})
  for (const c of filtrarCandidatos(candidatos, { ...filtros, serieId: undefined, serieIds: undefined })) if (c.serie_id) somar(serie, c.serie_id)

  for (const { tipo } of TIPOS_TAG_DEDICADOS) {
    const outros: Partial<Record<TipoTag, string[]>> = { ...filtros.tagsPorTipo }
    if (!filtros.tagsTodas?.includes(tipo)) delete outros[tipo]
    const porTag: Record<string, number> = (contagens[tipo] = {})
    // Conta todas as tags de cada item; quem mostra só consulta os ids do próprio tipo.
    for (const c of filtrarCandidatos(candidatos, { ...filtros, tagsPorTipo: outros })) for (const id of c.tagIds) somar(porTag, id)
  }

  contagens.capa = { sem: filtrarCandidatos(candidatos, { ...filtros, semCapa: false }).filter((c) => !c.capa_url?.trim()).length }
  contagens.isbn = { sem: filtrarCandidatos(candidatos, { ...filtros, semIsbn: false }).filter((c) => !c.isbn?.trim()).length }

  // Uso de cada tag na base inteira, sem filtro: ordem estável para os atalhos da folha.
  const uso: Record<string, number> = (contagens.uso = {})
  for (const c of candidatos) for (const id of c.tagIds) somar(uso, id)

  return contagens
}

export type PaginaDaColecao = { itens: ItemDeLista[]; total: number; contagens: Contagens }

/**
 * Os primeiros `limite` itens que casam com os filtros, o total e a contagem por opção. `estado` restringe a base
 * (os Desejos); `ordem` reordena em memória; sem ela vale a ordem do banco (`coluna`).
 */
export async function listarColecao(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  filtros: FiltrosItens,
  { limite, estado, coluna, ordem }: { limite: number; estado?: EstadoItem; coluna?: string; ordem?: OrdemColecao }
): Promise<PaginaDaColecao> {
  const candidatos = await carregarCandidatosDaColecao(supabase, { estado, orderBy: coluna ? { column: coluna, ascending: false } : undefined })
  const casam = filtrarCandidatos(candidatos, filtros)
  const ordenados = ordem ? ordenarColecao(casam, ordem) : casam
  return {
    itens: await listarCardsPorIds(supabase, ordenados.slice(0, limite).map((c) => c.id)),
    total: casam.length,
    contagens: contarPorOpcao(candidatos, filtros),
  }
}
