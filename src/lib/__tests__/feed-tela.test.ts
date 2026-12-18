import { describe, expect, it } from 'vitest'
import { agruparPorDia, fileiraDeAmigos, filtrarPosts, melhoresDaSemana, naSuaFilaENoFeed, rotuloDoDia, tituloDoLote, verboDoPost } from '@/lib/feed-tela'
import type { PostDoFeed } from '@/lib/feed'

const post = (itemId: string, extra: Partial<PostDoFeed> = {}): PostDoFeed =>
  ({
    itemId,
    apelido: 'ana',
    nome: 'Ana',
    proprio: false,
    serieNome: 'Sandman',
    titulo: 'Sandman',
    numeroVolume: 3,
    capa: null,
    nota: null,
    critica: null,
    criticaSpoiler: false,
    marcadoEm: '2026-12-18T15:00:00Z',
    qtd: 1,
    releitura: false,
    loteItens: null,
    serieNota: null,
    serieCritica: null,
    criticaGrupo: null,
    notaMedia: null,
    avaliados: 0,
    ...extra,
  }) as PostDoFeed

const ids = (l: { itemId: string }[]) => l.map((p) => p.itemId)

describe('filtrarPosts', () => {
  const posts = [post('a', { critica: 'boa' }), post('b', { proprio: true, apelido: 'eu' }), post('c', { apelido: 'bruno' })]

  it('com crítica, só eu e por pessoa', () => {
    expect(ids(filtrarPosts(posts, 'tudo'))).toEqual(['a', 'b', 'c'])
    expect(ids(filtrarPosts(posts, 'critica'))).toEqual(['a'])
    expect(ids(filtrarPosts(posts, 'eu'))).toEqual(['b'])
    expect(ids(filtrarPosts(posts, 'tudo', 'bruno'))).toEqual(['c'])
  })
})

describe('fileiraDeAmigos', () => {
  const amigos = [
    { apelido: 'zeca', nome: null, avatarUrl: null },
    { apelido: 'ana', nome: 'Ana', avatarUrl: null },
    { apelido: 'bruno', nome: 'Bruno', avatarUrl: null },
  ]
  const posts = [post('a', { apelido: 'bruno', marcadoEm: '2026-12-18T10:00:00Z' }), post('b', { apelido: 'ana', marcadoEm: '2026-12-10T10:00:00Z' })]

  it('anel em quem postou depois da visita, e essas pessoas primeiro', () => {
    expect(fileiraDeAmigos(amigos, posts, '2026-12-15T00:00:00Z').map((a) => [a.nome, a.novo])).toEqual([['Bruno', true], ['Ana', false], ['zeca', false]])
  })

  it('sem visita registrada não há anel', () => {
    expect(fileiraDeAmigos(amigos, posts, null).some((a) => a.novo)).toBe(false)
  })
})

describe('dias', () => {
  it('Hoje, Ontem e a data; o ano só quando muda', () => {
    expect(rotuloDoDia('2026-12-18', '2026-12-18')).toBe('Hoje')
    expect(rotuloDoDia('2026-12-17', '2026-12-18')).toBe('Ontem')
    expect(rotuloDoDia('2026-12-01', '2026-12-18')).toBe('1 de dezembro')
    expect(rotuloDoDia('2025-11-30', '2026-12-18')).toBe('30 de novembro de 2025')
  })

  it('agrupa pelo dia no fuso do app', () => {
    // 02:00 UTC do dia 18 ainda é dia 17 em São Paulo.
    const g = agruparPorDia(['2026-12-18T15:00:00Z', '2026-12-18T02:00:00Z', '2026-12-17T12:00:00Z'], (x) => x, '2026-12-18')
    expect(g.map((x) => [x.rotulo, x.itens.length])).toEqual([['Hoje', 1], ['Ontem', 2]])
  })
})

describe('lote', () => {
  const v = (numeroVolume: number | null, serieNome: string | null = 'Berserk') => ({ serieNome, numeroVolume })

  it('título por intervalo, por lista ou só a quantidade', () => {
    expect(tituloDoLote([v(7), v(6), v(8)])).toBe('Berserk #6 a #8')
    expect(tituloDoLote([v(2), v(5)])).toBe('Berserk #2 e #5')
    expect(tituloDoLote([v(1), v(3), v(5), v(7)])).toBe('4 volumes de Berserk')
    expect(tituloDoLote([v(1), v(1, 'Saga')])).toBe('2 volumes')
    expect(tituloDoLote([v(null), v(2)])).toBe('2 volumes de Berserk')
  })

  it('verbo', () => {
    expect(verboDoPost({ releitura: true, qtd: 1, loteItens: null })).toBe('releu')
    expect(verboDoPost({ releitura: false, qtd: 5, loteItens: null })).toBe('maratonou')
    expect(verboDoPost({ releitura: false, qtd: 2, loteItens: null })).toBe('leu')
  })
})

describe('coluna lateral', () => {
  const agora = new Date('2026-12-18T18:00:00Z')

  it('melhores: só amigos, na semana, com nota, uma por obra', () => {
    const posts = [
      post('a', { nota: 4 }),
      post('b', { nota: 5, numeroVolume: 4 }),
      post('c', { nota: 3, numeroVolume: 4 }),
      post('d', { nota: 5, proprio: true, numeroVolume: 9 }),
      post('e', { nota: 5, numeroVolume: 8, marcadoEm: '2026-12-01T10:00:00Z' }),
      post('f', { numeroVolume: 7 }),
    ]
    expect(ids(melhoresDaSemana(posts, agora))).toEqual(['b', 'a'])
  })

  it('cruza a fila com o que os amigos leram, inclusive dentro de um lote', () => {
    const fila = [
      { id: '1', titulo: 'Sandman', serieNome: 'Sandman', numeroVolume: 3, capaUrl: null },
      { id: '2', titulo: 'Maus', serieNome: null, numeroVolume: null, capaUrl: null },
      { id: '3', titulo: 'Saga', serieNome: 'Saga', numeroVolume: 1, capaUrl: null },
    ]
    const lote = post('b', { loteItens: [{ serieNome: null, titulo: 'MAUS', numeroVolume: null, nota: 5 }, { serieNome: 'Saga', titulo: 'Saga', numeroVolume: 2, nota: null }] as never })
    expect(naSuaFilaENoFeed([post('a', { nota: 4 }), lote], fila).map((x) => [x.id, x.nota])).toEqual([['1', 4], ['2', 5]])
    expect(naSuaFilaENoFeed([post('a', { proprio: true })], fila)).toEqual([])
  })
})
