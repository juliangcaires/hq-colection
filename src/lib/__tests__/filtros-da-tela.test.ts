import { describe, expect, it } from 'vitest'
import {
  chipsAtivos,
  comFiltro,
  comModoTodas,
  dimensoesDaBarra,
  maisUsadas,
  montarDimensoes,
  rotuloDoBotao,
  semFiltros,
} from '@/lib/filtros-da-tela'
import type { TagLite } from '@/lib/types'

const tags: TagLite[] = [
  { id: 'panini', nome: 'Panini', tipo: 'editora', cor: null },
  { id: 'jbc', nome: 'JBC', tipo: 'editora', cor: null },
  { id: 'batman', nome: 'Batman', tipo: 'personagem', cor: null },
] as TagLite[]
const series = [
  { id: 's1', nome: 'Berserk', tagIds: ['panini'] },
  { id: 's2', nome: 'Saga', tagIds: ['jbc'] },
]
const montar = (query: string, comEstado = true) =>
  montarDimensoes({ series, tags, contagens: { editora: { panini: 3 } }, params: new URLSearchParams(query), comEstado })
const dimensao = (query: string, param: string) => montar(query).find((d) => d.param === param)!

describe('montarDimensoes', () => {
  it('traz só os filtros com opção, com a contagem', () => {
    expect(montar('').map((d) => d.param)).toEqual(['estado', 'editora', 'serie', 'personagem'])
    expect(dimensao('', 'editora').opcoes.map((o) => [o.nome, o.qtd])).toEqual([['Panini', 3], ['JBC', 0]])
    expect(montar('', false).map((d) => d.param)).not.toContain('estado')
  })

  it('editora escolhida limita as séries, sem esconder a marcada', () => {
    expect(dimensao('editora=panini', 'serie').opcoes.map((o) => o.id)).toEqual(['s1'])
    expect(dimensao('editora=panini&serie=s2', 'serie').opcoes.map((o) => o.id)).toEqual(['s1', 's2'])
  })
})

describe('barra', () => {
  it('filtro em uso ganha botão próprio', () => {
    const params = new URLSearchParams('personagem=batman')
    expect(dimensoesDaBarra(montar('personagem=batman'), params).fixas.map((d) => d.param)).toContain('personagem')
    expect(dimensoesDaBarra(montar(''), new URLSearchParams()).escondidas.map((d) => d.param)).toEqual(['personagem'])
  })

  it('rótulo com um valor ou com a quantidade', () => {
    const d = dimensao('', 'editora')
    expect(rotuloDoBotao(d, [])).toBe('Editora')
    expect(rotuloDoBotao(d, ['jbc'])).toBe('Editora: JBC')
    expect(rotuloDoBotao(d, ['jbc', 'panini'])).toBe('Editora: 2')
  })
})

describe('chipsAtivos', () => {
  it('um chip por filtro, mais tipo, sem capa e sem ISBN', () => {
    const query = 'tipo=manga&editora=panini,jbc&capa=sem&isbn=sem&busca=x'
    expect(chipsAtivos(montar(query), new URLSearchParams(query))).toEqual([
      { param: 'tipo', label: '', valor: 'Mangá' },
      { param: 'editora', label: 'Editora', valor: 'Panini, JBC' },
      { param: 'capa', label: '', valor: 'Sem capa' },
      { param: 'isbn', label: '', valor: 'Sem ISBN' },
    ])
  })
})

describe('params', () => {
  it('trocar filtro zera a paginação; tirar o filtro tira o modo "todas" dele', () => {
    const params = new URLSearchParams('personagem=batman&todas=personagem,autor&limite=120&ordem=nota')
    const novo = comFiltro(params, 'personagem', [])
    expect(novo.toString()).toBe('todas=autor&ordem=nota')
    expect(params.get('limite')).toBe('120')
  })

  it('liga e desliga o modo "todas"', () => {
    const ligado = comModoTodas(new URLSearchParams(''), 'autor', true)
    expect(ligado.get('todas')).toBe('autor')
    expect(comModoTodas(ligado, 'autor', false).get('todas')).toBeNull()
  })

  it('limpar mantém exibição e ordem', () => {
    expect(semFiltros(new URLSearchParams('tipo=hq&agrupar=1&ordem=titulo&busca=x')).toString()).toBe('agrupar=1&ordem=titulo')
  })

  it('mais usadas mantém as marcadas', () => {
    const opcoes = [{ id: 'a', nome: 'A', qtd: 7, uso: 1 }, { id: 'b', nome: 'B', qtd: 0, uso: 9 }, { id: 'c', nome: 'C', qtd: 2, uso: 5 }]
    expect(maisUsadas(opcoes, ['a'], 2).map((o) => o.id)).toEqual(['b', 'c', 'a'])
  })
})
