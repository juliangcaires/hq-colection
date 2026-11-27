import { describe, expect, it } from 'vitest'
import { dataBr, estaACaminho, estaAtrasado, ordenarACaminho, separarACaminho, textoDaChegada } from '../a-caminho'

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
