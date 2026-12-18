/** O que as telas de filtro (folha no celular, barra no desktop) montam a partir da URL. Os params são os de `filtros-url.ts`. */

import { TIPOS_TAG_DEDICADOS } from '@/lib/tags-por-tipo'
import type { Contagens } from '@/lib/colecao'
import type { TagLite } from '@/lib/types'

/** `qtd` = quantos itens a opção traria agora; `uso` = em quantos itens aparece, sem filtro nenhum. */
export type OpcaoDeFiltro = { id: string; nome: string; qtd: number; uso: number }

/** Um filtro com lista de opções. `param` é a chave na URL. */
export type Dimensao = { param: string; label: string; opcoes: OpcaoDeFiltro[]; aceitaTodas: boolean }

export const ESTADOS_DO_FILTRO = [
  { id: 'desejo', nome: 'Desejo' },
  { id: 'a_caminho', nome: 'A caminho' },
  { id: 'comprado', nome: 'Comprado' },
  { id: 'lido', nome: 'Lido' },
]

export type SerieDoFiltro = { id: string; nome: string; tagIds: string[] }

export function idsDoParam(params: URLSearchParams, chave: string): string[] {
  return (params.get(chave) ?? '').split(',').filter(Boolean)
}

/** Na ordem em que aparecem na barra: os principais primeiro. */
export function montarDimensoes({
  series,
  tags,
  contagens,
  params,
  comEstado,
}: {
  series: SerieDoFiltro[]
  tags: TagLite[]
  contagens: Contagens
  params: URLSearchParams
  comEstado: boolean
}): Dimensao[] {
  const opcoes = (param: string, lista: { id: string; nome: string }[]) =>
    lista.map((o) => ({ id: o.id, nome: o.nome, qtd: contagens[param]?.[o.id] ?? 0, uso: contagens.uso?.[o.id] ?? 0 }))

  // Cascata: com editora escolhida, só as séries dela (e as já marcadas, para poder desmarcar).
  const editoras = idsDoParam(params, 'editora')
  const marcadas = idsDoParam(params, 'serie')
  const seriesVisiveis = series.filter(
    (s) => editoras.length === 0 || marcadas.includes(s.id) || editoras.some((id) => s.tagIds.includes(id))
  )

  const deTags = TIPOS_TAG_DEDICADOS.map(({ tipo, label }) => ({
    param: tipo as string,
    label,
    opcoes: opcoes(tipo, tags.filter((t) => t.tipo === tipo)),
    // O item tem uma editora só: "todas as escolhidas" não faria sentido.
    aceitaTodas: tipo !== 'editora',
  }))
  const porParam = new Map<string, Dimensao>(deTags.map((d) => [d.param, d]))
  porParam.set('estado', { param: 'estado', label: 'Estado', opcoes: opcoes('estado', ESTADOS_DO_FILTRO), aceitaTodas: false })
  porParam.set('serie', { param: 'serie', label: 'Série', opcoes: opcoes('serie', seriesVisiveis), aceitaTodas: false })

  const ordem = ['estado', 'editora', 'serie', 'autor', 'personagem', 'arco', 'selo', 'universo', 'outro']
  return ordem
    .filter((p) => comEstado || p !== 'estado')
    .map((p) => porParam.get(p)!)
    .filter((d) => d.opcoes.length > 0 || idsDoParam(params, d.param).length > 0)
}

/** Os filtros com botão próprio na barra: os quatro principais e qualquer outro que esteja em uso. */
export function dimensoesDaBarra(dimensoes: Dimensao[], params: URLSearchParams): { fixas: Dimensao[]; escondidas: Dimensao[] } {
  const principais = ['estado', 'editora', 'serie', 'autor']
  const fixa = (d: Dimensao) => principais.includes(d.param) || idsDoParam(params, d.param).length > 0
  return { fixas: dimensoes.filter(fixa), escondidas: dimensoes.filter((d) => !fixa(d)) }
}

/** "Comprado", "Panini, JBC" ou, a partir de três, a quantidade. */
export function valorDoFiltro(dimensao: Dimensao, ids: string[]): string {
  if (ids.length > 2) return String(ids.length)
  return ids.map((id) => dimensao.opcoes.find((o) => o.id === id)?.nome ?? '…').join(', ')
}

/** Rótulo do botão da barra: "Estado: Comprado", "Editora: 2" ou só o nome do filtro. */
export function rotuloDoBotao(dimensao: Dimensao, ids: string[]): string {
  if (ids.length === 0) return dimensao.label
  return `${dimensao.label}: ${ids.length === 1 ? valorDoFiltro(dimensao, ids) : ids.length}`
}

export type ChipAtivo = { param: string; label: string; valor: string }

/** Um chip por filtro em uso (a busca não vira chip: ela já está na caixa). */
export function chipsAtivos(dimensoes: Dimensao[], params: URLSearchParams): ChipAtivo[] {
  const chips: ChipAtivo[] = []
  const tipo = params.get('tipo')
  if (tipo === 'hq' || tipo === 'manga') chips.push({ param: 'tipo', label: '', valor: tipo === 'hq' ? 'HQ' : 'Mangá' })
  for (const d of dimensoes) {
    const ids = idsDoParam(params, d.param)
    if (ids.length === 0) continue
    const todas = d.aceitaTodas && ids.length > 1 && idsDoParam(params, 'todas').includes(d.param)
    chips.push({ param: d.param, label: d.label, valor: `${valorDoFiltro(d, ids)}${todas ? ' (todas)' : ''}` })
  }
  if (params.get('capa') === 'sem') chips.push({ param: 'capa', label: '', valor: 'Sem capa' })
  if (params.get('isbn') === 'sem') chips.push({ param: 'isbn', label: '', valor: 'Sem ISBN' })
  return chips
}

/** Os params com um filtro trocado. Mudou o recorte: a paginação ("carregar mais") recomeça. */
export function comFiltro(params: URLSearchParams, chave: string, valor: string | string[] | null): URLSearchParams {
  const novo = new URLSearchParams(params)
  const texto = Array.isArray(valor) ? valor.join(',') : valor
  if (texto) novo.set(chave, texto)
  else {
    novo.delete(chave)
    // Tirou o filtro: o modo "todas" dele também sai.
    const todas = idsDoParam(novo, 'todas').filter((t) => t !== chave)
    if (todas.length > 0) novo.set('todas', todas.join(','))
    else novo.delete('todas')
  }
  novo.delete('limite')
  return novo
}

export function comModoTodas(params: URLSearchParams, chave: string, todas: boolean): URLSearchParams {
  const atuais = new Set(idsDoParam(params, 'todas'))
  if (todas) atuais.add(chave)
  else atuais.delete(chave)
  return comFiltro(params, 'todas', [...atuais])
}

/** "Limpar filtros": modo de exibição e ordenação são da tela, não filtros, e sobrevivem. */
export function semFiltros(params: URLSearchParams): URLSearchParams {
  const novo = new URLSearchParams()
  for (const chave of ['agrupar', 'ordem']) {
    const valor = params.get(chave)
    if (valor) novo.set(chave, valor)
  }
  return novo
}

/** As opções mais usadas (para os atalhos da folha), em ordem que não muda ao filtrar, sem esconder as marcadas. */
export function maisUsadas(opcoes: OpcaoDeFiltro[], marcadas: string[], quantas: number): OpcaoDeFiltro[] {
  const ordenadas = [...opcoes].sort((a, b) => b.uso - a.uso || a.nome.localeCompare(b.nome, 'pt-BR'))
  const topo = ordenadas.slice(0, quantas)
  return [...topo, ...ordenadas.slice(quantas).filter((o) => marcadas.includes(o.id))]
}
