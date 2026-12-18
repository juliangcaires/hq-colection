/**
 * Regra da busca e dos filtros da Coleção, em memória (funções puras).
 *
 * A busca do banco (`ilike` no título) não ignora acento nem olha série/ISBN/autor/editora. Com ~900 itens
 * por usuário, ler as colunas leves de todos e filtrar aqui sai barato e não exige migration (unaccent etc.).
 */
import { normalizarIsbn } from '@/lib/isbn'
import { normalizarTexto } from '@/lib/texto'
import type { EstadoDoFiltro, FiltrosItens } from '@/lib/queries'
import type { EstadoItem, TipoObra, TipoTag } from '@/lib/types'

/** Tipos de tag cujo NOME entra no texto pesquisável (além de título, série e ISBN). */
export const TIPOS_TAG_PESQUISAVEIS: readonly TipoTag[] = ['autor', 'editora']

export type CandidatoDeBusca = {
  id: string
  titulo: string
  isbn: string | null
  capa_url: string | null
  estado: EstadoItem
  pedido_em: string | null
  tipo: TipoObra
  serie_id: string | null
  serieNome: string | null
  /** Tags efetivas: as do item MAIS as herdadas da série. */
  tagIds: ReadonlySet<string>
  /** Nomes das tags efetivas de autor/editora. */
  nomesPesquisaveis: string[]
}

export type ConsultaDeBusca = {
  /** Palavras normalizadas (sem acento, minúsculas); todas precisam aparecer (parcial vale). */
  palavras: string[]
  /** A busca parece um ISBN (só dígitos/hífens/espaços/X, 4+ dígitos): os dígitos, para comparar com o ISBN. */
  digitosIsbn: string | null
  /** ISBN completo e válido digitado, já em ISBN-13 (casa também ISBN-10 ↔ 13). */
  isbn13: string | null
}

/** Só os dígitos (e X do ISBN-10), maiúsculos: "978-85-…" e "97885…" viram o mesmo texto. */
export function compactarIsbn(isbn: string): string {
  return isbn.toUpperCase().replace(/[^0-9X]/g, '')
}

/** Prepara o texto digitado uma vez por requisição; `null` quando não sobra nada para buscar. */
export function prepararBusca(busca: string | undefined | null): ConsultaDeBusca | null {
  const bruto = (busca ?? '').trim()
  if (!bruto) return null
  const palavras = normalizarTexto(bruto).split(' ').filter(Boolean)
  const pareceIsbn = /^[0-9xX\s.\-]+$/.test(bruto)
  const digitos = compactarIsbn(bruto)
  const digitosIsbn = pareceIsbn && digitos.replace(/X/g, '').length >= 4 ? digitos : null
  if (palavras.length === 0 && !digitosIsbn) return null
  return { palavras, digitosIsbn, isbn13: digitosIsbn ? normalizarIsbn(bruto) : null }
}

/** Texto normalizado onde a busca procura: título, série, autor, editora e ISBN (compactado). */
export function textoPesquisavel(c: Pick<CandidatoDeBusca, 'titulo' | 'serieNome' | 'isbn' | 'nomesPesquisaveis'>): string {
  return normalizarTexto(
    [c.titulo, c.serieNome ?? '', ...c.nomesPesquisaveis, c.isbn ? compactarIsbn(c.isbn) : ''].join(' ')
  )
}

export function casaComBusca(c: CandidatoDeBusca, consulta: ConsultaDeBusca, texto = textoPesquisavel(c)): boolean {
  if (consulta.digitosIsbn && c.isbn) {
    const isbnDoItem = compactarIsbn(c.isbn)
    if (isbnDoItem.includes(consulta.digitosIsbn)) return true
    if (consulta.isbn13 && normalizarIsbn(c.isbn) === consulta.isbn13) return true
  }
  if (consulta.palavras.length === 0) return false
  return consulta.palavras.every((p) => texto.includes(p))
}

function semValor(valor: string | null): boolean {
  return valor === null || valor.trim() === ''
}

/** Em qual opção do filtro de estado o item cai ("a caminho" = desejo com pedido). */
export function estadoDoFiltro(c: Pick<CandidatoDeBusca, 'estado' | 'pedido_em'>): EstadoDoFiltro {
  if (c.estado === 'desejo') return semValor(c.pedido_em) ? 'desejo' : 'a_caminho'
  return c.estado
}

/**
 * Todos os filtros da Coleção sobre um item (E entre grupos). Dentro de um grupo: OU (basta uma das escolhidas), a
 * não ser nos tipos de tag em `tagsTodas`, que exigem TODAS.
 * Estado "desejo" com `aCaminho: true` = "a caminho" (desejo com `pedido_em`); `aCaminho: false` = os outros desejos.
 */
export function casaComFiltros(c: CandidatoDeBusca, f: FiltrosItens, consulta = prepararBusca(f.busca)): boolean {
  if (f.estados?.length) {
    if (!f.estados.includes(estadoDoFiltro(c))) return false
  } else {
    if (f.estado && c.estado !== f.estado) return false
    if (f.aCaminho === true && semValor(c.pedido_em)) return false
    if (f.aCaminho === false && !semValor(c.pedido_em)) return false
  }
  if (f.tipo && c.tipo !== f.tipo) return false
  if (f.serieIds?.length) {
    if (!c.serie_id || !f.serieIds.includes(c.serie_id)) return false
  } else if (f.serieId && c.serie_id !== f.serieId) return false
  if (f.semCapa && !semValor(c.capa_url)) return false
  if (f.semIsbn && !semValor(c.isbn)) return false
  for (const [tipo, ids] of Object.entries(f.tagsPorTipo ?? {}) as [TipoTag, string[] | undefined][]) {
    if (!ids || ids.length === 0) continue
    const casa = f.tagsTodas?.includes(tipo) ? ids.every((id) => c.tagIds.has(id)) : ids.some((id) => c.tagIds.has(id))
    if (!casa) return false
  }
  if (consulta && !casaComBusca(c, consulta)) return false
  return true
}

/** Filtra preservando a ordem recebida. A busca é preparada uma vez só. */
export function filtrarCandidatos<T extends CandidatoDeBusca>(candidatos: T[], f: FiltrosItens): T[] {
  const consulta = prepararBusca(f.busca)
  return candidatos.filter((c) => casaComFiltros(c, f, consulta))
}
