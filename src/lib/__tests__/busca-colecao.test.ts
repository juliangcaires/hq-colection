import { describe, expect, it } from 'vitest'
import {
  casaComFiltros,
  compactarIsbn,
  filtrarCandidatos,
  prepararBusca,
  type CandidatoDeBusca,
} from '@/lib/busca-colecao'
import { lerFiltrosDaUrl } from '@/lib/filtros-url'

const PANINI = '11111111-1111-4111-8111-111111111111'
const DC = '22222222-2222-4222-8222-222222222222'
const MARVEL_UNIVERSO = '33333333-3333-4333-8333-333333333333'

function item(extra: Partial<CandidatoDeBusca> & { id: string; titulo: string }): CandidatoDeBusca {
  return {
    isbn: null,
    capa_url: null,
    estado: 'comprado',
    pedido_em: null,
    tipo: 'hq',
    serie_id: null,
    serieNome: null,
    tagIds: new Set(),
    nomesPesquisaveis: [],
    ...extra,
  }
}

const queda = item({
  id: 'queda',
  titulo: 'A Queda do Morcego',
  isbn: '978-85-7351-456-8',
  serieNome: 'Batman: A Queda do Morcego',
  tagIds: new Set([PANINI]),
  nomesPesquisaveis: ['Panini', 'Chuck Dixon'],
  estado: 'desejo',
})
const ano1 = item({
  id: 'ano1',
  titulo: 'Batman: Ano Um',
  isbn: '9788583680024',
  tagIds: new Set([PANINI]),
  nomesPesquisaveis: ['Panini', 'Frank Miller'],
  estado: 'desejo',
  pedido_em: '2026-12-01',
  capa_url: 'capas/ano1.jpg',
})
const watchmen = item({
  id: 'watch',
  titulo: 'Watchmen',
  tagIds: new Set([DC]),
  nomesPesquisaveis: ['DC', 'Alan Moore'],
  estado: 'desejo',
  capa_url: 'capas/w.jpg',
})
const onePiece = item({
  id: 'op1',
  titulo: 'One Piece 1',
  tipo: 'manga',
  isbn: '   ',
  serieNome: 'One Piece',
  serie_id: 's-op',
  tagIds: new Set([PANINI, MARVEL_UNIVERSO]),
  nomesPesquisaveis: ['Panini', 'Eiichiro Oda'],
  estado: 'lido',
})
const todos = [queda, ano1, watchmen, onePiece]

const ids = (lista: CandidatoDeBusca[]) => lista.map((i) => i.id)
const busca = (texto: string) => ids(filtrarCandidatos(todos, { busca: texto }))

describe('busca da coleção', () => {
  it('casa palavras soltas, sem acento e sem diferenciar caixa', () => {
    expect(busca('queda morcego')).toEqual(['queda'])
    expect(busca('QUEDA DO MORCEGO')).toEqual(['queda'])
    expect(busca('quéda do mórcego')).toEqual(['queda'])
  })

  it('busca sem acento encontra título com acento', () => {
    const lista = [item({ id: 'inv', titulo: 'Invencível: Edição Definitiva' })]
    expect(ids(filtrarCandidatos(lista, { busca: 'invencivel edicao' }))).toEqual(['inv'])
  })

  it('encontra pelo ISBN com hífen, sem hífen e por trecho', () => {
    expect(busca('978-85-7351-456-8')).toEqual(['queda'])
    expect(busca('9788573514568')).toEqual(['queda'])
    // ISBN cadastrado sem hífen, buscado com hífen
    expect(busca('978-85-8368-002-4')).toEqual(['ano1'])
    expect(busca('583680024')).toEqual(['ano1'])
  })

  it('ISBN-10 casa o ISBN-13 cadastrado', () => {
    expect(prepararBusca('85-8368-002-7')?.isbn13).toBe('9788583680024')
    expect(busca('85-8368-002-7')).toEqual(['ano1'])
  })

  it('procura também na série, no autor e na editora', () => {
    expect(busca('frank miller')).toEqual(['ano1'])
    expect(busca('moore')).toEqual(['watch'])
    expect(busca('one piece')).toEqual(['op1'])
    expect(busca('panini batman')).toEqual(['queda', 'ano1'])
  })

  it('busca vazia ou só espaços não filtra', () => {
    expect(prepararBusca('   ')).toBeNull()
    expect(busca('')).toEqual(ids(todos))
  })

  it('compactarIsbn tira hífens e espaços', () => {
    expect(compactarIsbn('978-85 7351.456-x')).toBe('978857351456X')
  })
})

describe('filtros da coleção', () => {
  it('combina status + editora (E entre grupos)', () => {
    const f = lerFiltrosDaUrl({ estado: 'desejo', editora: PANINI })
    // "desejo" no filtro = desejos sem pedido; Ano Um está a caminho, One Piece é lido, Watchmen é DC.
    expect(ids(filtrarCandidatos(todos, f))).toEqual(['queda'])
  })

  it('"a caminho" = desejo com pedido_em', () => {
    const f = lerFiltrosDaUrl({ estado: 'a_caminho', editora: PANINI })
    expect(ids(filtrarCandidatos(todos, f))).toEqual(['ano1'])
  })

  it('filtro "sem ISBN" trata nulo e texto em branco como sem ISBN', () => {
    const f = lerFiltrosDaUrl({ isbn: 'sem' })
    expect(f.semIsbn).toBe(true)
    expect(ids(filtrarCandidatos(todos, f))).toEqual(['watch', 'op1'])
  })

  it('"sem ISBN" + "sem capa" + busca combinam', () => {
    const f = lerFiltrosDaUrl({ isbn: 'sem', capa: 'sem', busca: 'piece' })
    expect(ids(filtrarCandidatos(todos, f))).toEqual(['op1'])
  })

  it('dentro do mesmo tipo de tag basta uma (OU)', () => {
    expect(casaComFiltros(watchmen, { tagsPorTipo: { editora: [PANINI, DC] } })).toBe(true)
    expect(casaComFiltros(watchmen, { tagsPorTipo: { editora: [PANINI] } })).toBe(false)
  })

  it('tipo e série também filtram', () => {
    expect(ids(filtrarCandidatos(todos, { tipo: 'manga' }))).toEqual(['op1'])
    expect(ids(filtrarCandidatos(todos, { serieId: 's-op' }))).toEqual(['op1'])
  })

  it('aguenta ~900 itens rápido', () => {
    const muitos = Array.from({ length: 900 }, (_, i) =>
      item({ id: `i${i}`, titulo: `Título Número ${i}`, isbn: `97885${String(i).padStart(8, '0')}`, nomesPesquisaveis: ['Panini'] })
    )
    const t0 = performance.now()
    for (let k = 0; k < 20; k++) filtrarCandidatos(muitos, { busca: 'titulo numero 899' })
    expect((performance.now() - t0) / 20).toBeLessThan(50)
    expect(ids(filtrarCandidatos(muitos, { busca: 'titulo numero 899' }))).toEqual(['i899'])
  })
})

describe('seleção múltipla nos filtros', () => {
  it('vários estados combinam com OU, incluindo "a caminho"', () => {
    const f = lerFiltrosDaUrl({ estado: 'a_caminho,lido' })
    expect(f.estados).toEqual(['a_caminho', 'lido'])
    expect(f.estado).toBeUndefined()
    expect(ids(filtrarCandidatos(todos, f))).toEqual(['ano1', 'op1'])
  })

  it('um estado só continua como antes (estado + aCaminho)', () => {
    const f = lerFiltrosDaUrl({ estado: 'desejo' })
    expect(f).toMatchObject({ estado: 'desejo', aCaminho: false })
    expect(f.estados).toBeUndefined()
  })

  it('estado inválido na lista é ignorado', () => {
    expect(lerFiltrosDaUrl({ estado: 'lido,xyz' })).toMatchObject({ estado: 'lido' })
  })

  it('várias editoras combinam com OU e ainda fazem E com o estado', () => {
    const f = lerFiltrosDaUrl({ editora: `${PANINI},${DC}`, estado: 'desejo,a_caminho' })
    expect(ids(filtrarCandidatos(todos, f))).toEqual(['queda', 'ano1', 'watch'])
  })

  it('várias séries combinam com OU', () => {
    const S1 = '44444444-4444-4444-8444-444444444444'
    const S2 = '55555555-5555-4555-8555-555555555555'
    const lista = [item({ id: 'a', titulo: 'A', serie_id: S1 }), item({ id: 'b', titulo: 'B', serie_id: S2 }), item({ id: 'c', titulo: 'C' })]
    const f = lerFiltrosDaUrl({ serie: `${S1},${S2}` })
    expect(f.serieIds).toEqual([S1, S2])
    expect(ids(filtrarCandidatos(lista, f))).toEqual(['a', 'b'])
  })

  it('modo "todas" exige todas as tags do tipo; "qualquer" basta uma', () => {
    const BATMAN = '66666666-6666-4666-8666-666666666666'
    const CORINGA = '77777777-7777-4777-8777-777777777777'
    const lista = [
      item({ id: 'so-batman', titulo: 'X', tagIds: new Set([BATMAN]) }),
      item({ id: 'os-dois', titulo: 'Y', tagIds: new Set([BATMAN, CORINGA]) }),
    ]
    const qualquer = lerFiltrosDaUrl({ personagem: `${BATMAN},${CORINGA}` })
    expect(ids(filtrarCandidatos(lista, qualquer))).toEqual(['so-batman', 'os-dois'])
    const todas = lerFiltrosDaUrl({ personagem: `${BATMAN},${CORINGA}`, todas: 'personagem' })
    expect(todas.tagsTodas).toEqual(['personagem'])
    expect(ids(filtrarCandidatos(lista, todas))).toEqual(['os-dois'])
  })

  it('`todas` de um tipo sem tag escolhida (ou desconhecido) é ignorado', () => {
    expect(lerFiltrosDaUrl({ todas: 'personagem,xyz' }).tagsTodas).toBeUndefined()
  })
})

describe('condicaoDeEstados (PostgREST)', () => {
  it('monta o OR com "desejo" e "a caminho" separados por pedido_em', async () => {
    const { condicaoDeEstados } = await import('@/lib/queries')
    expect(condicaoDeEstados(['desejo', 'a_caminho', 'lido'])).toBe(
      'and(estado.eq.desejo,pedido_em.is.null),and(estado.eq.desejo,pedido_em.not.is.null),estado.eq.lido'
    )
  })
})
