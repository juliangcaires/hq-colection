import { describe, expect, it } from 'vitest'
import {
  agruparACaminho,
  dataBr,
  estaACaminho,
  estaAtrasado,
  ordenarACaminho,
  patchACaminho,
  patchAdquirir,
  resumoDaCompra,
  separarACaminho,
  textoDaChegada,
} from '../a-caminho'
import { aCaminhoInputSchema, aCaminhoPorItemSchema, itemInputSchema } from '../schemas'

const d = (id: string, pedido_em: string | null, previsao_chegada: string | null = null, estado: 'desejo' | 'comprado' | 'lido' = 'desejo') => ({
  id,
  estado,
  pedido_em,
  previsao_chegada,
})

describe('estaACaminho', () => {
  it('é desejo com pedido; comprado com pedido gravado (histórico) não é', () => {
    expect(estaACaminho(d('a', '2026-11-20'))).toBe(true)
    expect(estaACaminho(d('b', null))).toBe(false)
    expect(estaACaminho(d('c', '2026-11-20', null, 'comprado'))).toBe(false)
    expect(estaACaminho(d('d', '2026-11-20', null, 'lido'))).toBe(false)
  })
})

describe('estaAtrasado', () => {
  const hoje = '2026-11-27'
  it('só quando a previsão já passou (hoje ainda não é atraso)', () => {
    expect(estaAtrasado(d('a', '2026-11-01', '2026-11-26'), hoje)).toBe(true)
    expect(estaAtrasado(d('b', '2026-11-01', '2026-11-27'), hoje)).toBe(false)
    expect(estaAtrasado(d('c', '2026-11-01', '2026-12-01'), hoje)).toBe(false)
  })
  it('sem previsão nunca atrasa; item que já chegou também não', () => {
    expect(estaAtrasado(d('a', '2026-11-01'), hoje)).toBe(false)
    expect(estaAtrasado(d('b', '2026-11-01', '2026-11-02', 'comprado'), hoje)).toBe(false)
  })
})

describe('separarACaminho e ordenarACaminho', () => {
  it('separa mantendo a ordem de cada lado', () => {
    const { aCaminho, desejos } = separarACaminho([d('1', null), d('2', '2026-11-01'), d('3', null), d('4', '2026-11-02')])
    expect(aCaminho.map((x) => x.id)).toEqual(['2', '4'])
    expect(desejos.map((x) => x.id)).toEqual(['1', '3'])
  })

  it('ordena pela previsão, sem previsão por último, empate pela data do pedido', () => {
    const itens = [
      d('sem-b', '2026-11-10'),
      d('dez', '2026-11-01', '2026-12-10'),
      d('sem-a', '2026-11-05'),
      d('nov', '2026-11-03', '2026-11-20'),
      d('dez-antes', '2026-10-01', '2026-12-10'),
    ]
    expect(ordenarACaminho(itens).map((x) => x.id)).toEqual(['nov', 'dez-antes', 'dez', 'sem-a', 'sem-b'])
    expect(itens[0].id).toBe('sem-b') // não muda a lista original
  })
})

describe('textos', () => {
  it('data brasileira e texto da chegada', () => {
    expect(dataBr('2026-12-05')).toBe('05/12/2026')
    expect(dataBr(null)).toBe('—')
    expect(textoDaChegada(d('a', '2026-11-01'), '2026-11-27')).toBe('Sem previsão')
    expect(textoDaChegada(d('a', '2026-11-01', '2026-12-05'), '2026-11-27')).toBe('Chega em 05/12/2026')
    expect(textoDaChegada(d('a', '2026-11-01', '2026-11-20'), '2026-11-27')).toBe('Atrasado desde 20/11/2026')
  })
})

describe('filtro de estado da coleção (?estado=)', () => {
  it('"a_caminho" vira desejo com pedido; "desejo" passa a ser só os desejos sem pedido; os outros não mudam', async () => {
    const { lerFiltrosDaUrl } = await import('../filtros-url')
    expect(lerFiltrosDaUrl({ estado: 'a_caminho' })).toMatchObject({ estado: 'desejo', aCaminho: true })
    expect(lerFiltrosDaUrl({ estado: 'desejo' })).toMatchObject({ estado: 'desejo', aCaminho: false })
    const comprado = lerFiltrosDaUrl({ estado: 'comprado' })
    expect(comprado.estado).toBe('comprado')
    expect(comprado.aCaminho).toBeUndefined()
    const lixo = lerFiltrosDaUrl({ estado: 'qualquer' })
    expect(lixo.estado).toBeUndefined()
    expect(lixo.aCaminho).toBeUndefined()
  })
})

describe('patchACaminho (lote)', () => {
  it('grava pedido e previsão; loja e preço só quando preenchidos', () => {
    expect(patchACaminho({ pedido_em: '2026-11-27', previsao_chegada: '2026-12-10', loja: 'Amazon', preco: 39.9 })).toEqual({
      pedido_em: '2026-11-27', previsao_chegada: '2026-12-10', loja: 'Amazon', preco: 39.9,
    })
    const vazio = patchACaminho({ pedido_em: '2026-11-27', previsao_chegada: '', loja: '', preco: null })
    expect(vazio).toEqual({ pedido_em: '2026-11-27', previsao_chegada: null })
    expect(vazio).not.toHaveProperty('loja')
    expect(vazio).not.toHaveProperty('preco')
  })
  it('preço zero é preenchido (brinde), não vazio', () => {
    expect(patchACaminho({ pedido_em: '2026-11-27', preco: 0 })).toMatchObject({ preco: 0 })
  })
})

describe('patchAdquirir (lote)', () => {
  it('desejo comum: como sempre, vazio grava sem valor', () => {
    expect(patchAdquirir({ data_aquisicao: '2026-11-27', loja: '', preco: null }, false)).toEqual({
      estado: 'comprado', data_aquisicao: '2026-11-27', loja: null, preco: null,
    })
  })
  it('a caminho: vazio mantém loja e preço do pedido; preenchido sobrescreve', () => {
    const vazio = patchAdquirir({ data_aquisicao: '2026-11-27', loja: '', preco: null }, true)
    expect(vazio).toEqual({ estado: 'comprado', data_aquisicao: '2026-11-27' })
    expect(patchAdquirir({ data_aquisicao: '2026-11-27', loja: 'Panini', preco: 20 }, true)).toEqual({
      estado: 'comprado', data_aquisicao: '2026-11-27', loja: 'Panini', preco: 20,
    })
  })
})

describe('aCaminhoInputSchema', () => {
  it('recusa previsão antes do pedido; aceita igual, depois ou vazia', () => {
    expect(aCaminhoInputSchema.safeParse({ pedido_em: '2026-11-27', previsao_chegada: '2026-11-26' }).success).toBe(false)
    expect(aCaminhoInputSchema.safeParse({ pedido_em: '2026-11-27', previsao_chegada: '2026-11-27' }).success).toBe(true)
    expect(aCaminhoInputSchema.safeParse({ pedido_em: '2026-11-27', previsao_chegada: '' }).success).toBe(true)
    expect(aCaminhoInputSchema.safeParse({ pedido_em: '2026-11-27', previsao_chegada: null }).success).toBe(true)
  })
  it('exige a data do pedido', () => {
    expect(aCaminhoInputSchema.safeParse({ pedido_em: '' }).success).toBe(false)
  })
})

describe('agruparACaminho (0039)', () => {
  const c = (id: string, previsao: string | null, compra_id: string | null) => ({ ...d(id, '2026-11-20', previsao), compra_id })

  it('itens da mesma compra viram um bloco na posição do primeiro; soltos seguem na ordem', () => {
    const ordenados = ordenarACaminho([
      c('a', '2026-12-01', null),
      c('b', '2026-12-05', 'X'),
      c('c', '2026-12-05', 'X'),
      c('d', null, null),
      c('e', '2026-12-03', null),
    ])
    const blocos = agruparACaminho(ordenados)
    expect(blocos.map((b) => (b.tipo === 'item' ? b.item.id : `compra:${b.itens.map((i) => i.id).join('')}`))).toEqual([
      'a',
      'e',
      'compra:bc',
      'd',
    ])
  })

  it('compra atrasada sobe com a previsão (ordem da seção), sem previsão vai por último', () => {
    const blocos = agruparACaminho(ordenarACaminho([c('a', '2026-12-10', null), c('b', null, 'Y'), c('c', null, 'Y'), c('d', '2026-11-01', 'Z'), c('e', '2026-11-01', 'Z')]))
    expect(blocos.map((b) => (b.tipo === 'item' ? b.item.id : b.compraId))).toEqual(['Z', 'a', 'Y'])
  })

  it('compra com um item só (os outros já chegaram) volta a ser card comum', () => {
    const blocos = agruparACaminho([c('a', null, 'X'), c('b', null, null)])
    expect(blocos.every((b) => b.tipo === 'item')).toBe(true)
  })
})

describe('resumoDaCompra (0039)', () => {
  const it2 = (previsao: string | null, loja: string | null, preco: number | null) => ({ ...d('x', '2026-11-20', previsao), loja, preco })

  it('loja única, pedido, previsão, total e atraso', () => {
    expect(resumoDaCompra([it2('2026-11-25', 'Amazon', 39.9), it2('2026-11-25', 'Amazon', 20.1)], '2026-11-27')).toEqual({
      loja: 'Amazon',
      pedido_em: '2026-11-20',
      previsao_chegada: '2026-11-25',
      atrasado: true,
      total: 60,
    })
  })

  it('lojas diferentes, sem preço e sem previsão', () => {
    expect(resumoDaCompra([it2(null, 'A', null), it2(null, 'B', null)], '2026-11-27')).toMatchObject({
      loja: 'Várias lojas',
      previsao_chegada: null,
      atrasado: false,
      total: null,
    })
  })
})

describe('aCaminhoPorItemSchema (0039)', () => {
  const ID1 = '00000000-0000-4000-8000-000000000001'
  const ID2 = '00000000-0000-4000-8000-000000000002'

  it('aceita dados diferentes por item', () => {
    const r = aCaminhoPorItemSchema.parse([
      { itemId: ID1, pedido_em: '2026-11-27', previsao_chegada: '2026-12-10', loja: 'Amazon', preco: 30 },
      { itemId: ID2, pedido_em: '2026-11-01' },
    ])
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ itemId: ID1, loja: 'Amazon', preco: 30 })
  })

  it('previsão antes do pedido em qualquer item recusa a lista', () => {
    expect(
      aCaminhoPorItemSchema.safeParse([
        { itemId: ID1, pedido_em: '2026-11-27' },
        { itemId: ID2, pedido_em: '2026-11-27', previsao_chegada: '2026-11-20' },
      ]).success
    ).toBe(false)
  })

  it('recusa lista vazia e item repetido', () => {
    expect(aCaminhoPorItemSchema.safeParse([]).success).toBe(false)
    expect(aCaminhoPorItemSchema.safeParse([{ itemId: ID1, pedido_em: '2026-11-27' }, { itemId: ID1, pedido_em: '2026-11-27' }]).success).toBe(false)
  })
})

describe('itemInputSchema.compra_id (0039)', () => {
  const base = { titulo: 'X', tipo: 'manga', estado: 'desejo' }
  it('o formulário só pode limpar a compra (null) ou não mandar', () => {
    expect(itemInputSchema.parse({ ...base, compra_id: null }).compra_id).toBeNull()
    expect('compra_id' in itemInputSchema.parse(base)).toBe(false)
    expect(itemInputSchema.safeParse({ ...base, compra_id: '00000000-0000-4000-8000-000000000001' }).success).toBe(false)
  })
})
