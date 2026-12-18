import { describe, expect, it } from 'vitest'
import { contarPorOpcao, lerOrdemColecao, ordenarColecao } from '@/lib/colecao'
import type { CandidatoDaColecao } from '@/lib/queries'

const item = (id: string, extra: Partial<CandidatoDaColecao> = {}): CandidatoDaColecao => ({
  id,
  titulo: id,
  isbn: null,
  capa_url: 'x',
  estado: 'comprado',
  pedido_em: null,
  tipo: 'hq',
  serie_id: null,
  serieNome: null,
  numero_volume: null,
  nota: null,
  created_at: `2026-01-0${id.length}`,
  tagIds: new Set(),
  nomesPesquisaveis: [],
  ...extra,
})

const ids = (l: { id: string }[]) => l.map((i) => i.id)

describe('ordenarColecao', () => {
  const itens = [
    item('a', { titulo: 'Sandman #10', serieNome: 'Sandman', numero_volume: 10, nota: 4, created_at: '2026-01-03' }),
    item('b', { titulo: 'Avulso', nota: null, created_at: '2026-01-02' }),
    item('c', { titulo: 'Sandman #2', serieNome: 'Sandman', numero_volume: 2, nota: 5, created_at: '2026-01-01' }),
  ]

  it('recentes e antigos', () => {
    expect(ids(ordenarColecao(itens, 'recentes'))).toEqual(['a', 'b', 'c'])
    expect(ids(ordenarColecao(itens, 'antigos'))).toEqual(['c', 'b', 'a'])
  })

  it('título compara número como número', () => {
    expect(ids(ordenarColecao(itens, 'titulo'))).toEqual(['b', 'c', 'a'])
  })

  it('série e volume deixa os avulsos no fim; nota deixa sem nota no fim', () => {
    expect(ids(ordenarColecao(itens, 'serie'))).toEqual(['c', 'a', 'b'])
    expect(ids(ordenarColecao(itens, 'nota'))).toEqual(['c', 'a', 'b'])
  })

  it('não altera a lista recebida', () => {
    ordenarColecao(itens, 'nota')
    expect(ids(itens)).toEqual(['a', 'b', 'c'])
  })

  it('ordem desconhecida vale recentes', () => {
    expect(lerOrdemColecao('x')).toBe('recentes')
    expect(lerOrdemColecao(undefined)).toBe('recentes')
    expect(lerOrdemColecao('nota')).toBe('nota')
  })
})

describe('contarPorOpcao', () => {
  const itens = [
    item('a', { serie_id: 's1', tagIds: new Set(['panini', 'batman']) }),
    item('b', { serie_id: 's1', tagIds: new Set(['jbc']), estado: 'lido' }),
    item('c', { serie_id: 's2', tagIds: new Set(['panini']), estado: 'desejo', pedido_em: '2026-01-01', capa_url: null }),
    item('d', { tagIds: new Set(['panini', 'coringa']), estado: 'desejo' }),
  ]

  it('cada filtro é contado com os outros aplicados, sem o próprio', () => {
    const c = contarPorOpcao(itens, { tagsPorTipo: { editora: ['panini'] } })
    expect(c.editora).toMatchObject({ panini: 3, jbc: 1 })
    expect(c.serie).toEqual({ s1: 1, s2: 1 })
    expect(c.estado).toEqual({ comprado: 1, a_caminho: 1, desejo: 1 })
  })

  it('o estado escolhido limita as outras contagens, não a si mesmo', () => {
    const c = contarPorOpcao(itens, { estado: 'lido' })
    expect(c.estado).toEqual({ comprado: 1, lido: 1, a_caminho: 1, desejo: 1 })
    expect(c.serie).toEqual({ s1: 1 })
  })

  it('em modo "todas" a contagem estreita com a própria seleção', () => {
    const tags = { personagem: ['batman'] }
    expect(contarPorOpcao(itens, { tagsPorTipo: tags }).personagem.coringa).toBe(1)
    expect(contarPorOpcao(itens, { tagsPorTipo: tags, tagsTodas: ['personagem'] }).personagem.coringa).toBeUndefined()
  })

  it('sem capa e sem ISBN', () => {
    const c = contarPorOpcao(itens, {})
    expect(c.capa.sem).toBe(1)
    expect(c.isbn.sem).toBe(4)
  })
})
