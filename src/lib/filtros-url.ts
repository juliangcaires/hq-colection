import { z } from 'zod'
import { TIPOS_TAG_DEDICADOS } from '@/lib/tags-por-tipo'
import type { FiltrosItens } from '@/lib/queries'
import type { TipoTag } from '@/lib/types'

const uuid = z.string().uuid()
const tipoObra = z.enum(['hq', 'manga'])
/** `a_caminho` (0038) não é estado do banco: é desejo com pedido feito. "desejo" no filtro quer dizer os outros desejos. */
const estadoDoFiltro = z.enum(['desejo', 'comprado', 'lido', 'a_caminho'])

/** Id válido ou `null` (para `/item/abc` virar 404 em vez de erro do banco). */
export function uuidOuNull(valor: string | undefined): string | null {
  const r = uuid.safeParse(valor)
  return r.success ? r.data : null
}

/**
 * Lê os filtros de `?estado=…&tipo=…` da URL. Estado, série e tags aceitam lista separada por vírgula (OU);
 * `?todas=personagem,autor` exige TODAS as tags escolhidas nesses tipos. Valor inválido é IGNORADO (a lista aparece sem
 * aquele filtro) em vez de derrubar a página com HTTP 500 por causa de um link digitado errado.
 */
export function lerFiltrosDaUrl(params: Record<string, string | undefined>): FiltrosItens {
  const tagsPorTipo: Partial<Record<TipoTag, string[]>> = {}
  for (const { tipo } of TIPOS_TAG_DEDICADOS) {
    const ids = (params[tipo] ?? '')
      .split(',')
      .filter((id) => uuid.safeParse(id).success)
      .slice(0, 50)
    if (ids.length > 0) tagsPorTipo[tipo] = ids
  }

  // `?estado=desejo,lido`: lista (OU). Um só continua saindo como `estado`/`aCaminho`, como sempre.
  const estados = [
    ...new Set((params.estado ?? '').split(',').map((e) => estadoDoFiltro.safeParse(e).data).filter((e) => e !== undefined)),
  ]
  const estado = estados.length === 1 ? estados[0] : undefined
  const serieIds = [...new Set((params.serie ?? '').split(',').filter((id) => uuid.safeParse(id).success))].slice(0, 50)
  const tiposTodas = new Set((params.todas ?? '').split(','))
  const tagsTodas = TIPOS_TAG_DEDICADOS.map(({ tipo }) => tipo).filter((t) => tiposTodas.has(t) && tagsPorTipo[t])

  return {
    estado: estado === 'a_caminho' ? 'desejo' : estado,
    ...(estado === 'a_caminho' && { aCaminho: true }),
    ...(estado === 'desejo' && { aCaminho: false }),
    ...(estados.length > 1 && { estados }),
    tipo: tipoObra.safeParse(params.tipo).data,
    serieId: serieIds.length === 1 ? serieIds[0] : undefined,
    ...(serieIds.length > 1 && { serieIds }),
    ...(tagsTodas.length > 0 && { tagsTodas }),
    busca: params.busca?.trim().slice(0, 100) || undefined,
    semCapa: params.capa === 'sem',
    semIsbn: params.isbn === 'sem',
    tagsPorTipo,
  }
}

export const ITENS_POR_PAGINA = 60
const LIMITE_MAXIMO = 3000

/** `?limite=` do "carregar mais": inteiro entre uma página e o teto; qualquer outra coisa vale uma página. */
export function lerLimite(valor: string | undefined): number {
  const n = Number(valor)
  if (!Number.isInteger(n) || n < ITENS_POR_PAGINA) return ITENS_POR_PAGINA
  return Math.min(n, LIMITE_MAXIMO)
}

export const RANKING_POR_PAGINA = 25

/** `?limite=` do ranking: de uma página (25) até 500, em inteiros; o resto vale uma página. */
export function lerLimiteRanking(valor: string | undefined): number {
  const n = Number(valor)
  if (!Number.isInteger(n) || n < RANKING_POR_PAGINA) return RANKING_POR_PAGINA
  return Math.min(n, 500)
}

/** Só `hq` ou `manga`; qualquer outra coisa vale "todos". */
export function lerTipoDaUrl(valor: string | undefined) {
  return tipoObra.safeParse(valor).data
}

/** `?agrupar=serie` liga o modo agrupado de Desejos; qualquer outro valor vale a grade. */
export function lerAgruparPorSerie(valor: string | undefined): boolean {
  return valor === 'serie'
}
