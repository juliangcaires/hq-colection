import { describe, expect, it } from 'vitest'
import { alturasDoGrafico, anoDeInicio, destaqueDoAno, lidosRecentes, linhaDoPerfil } from '@/lib/perfil'
import type { EntradaDoDiario } from '@/lib/diario'

describe('anoDeInicio', () => {
  it('fica com o mais antigo entre aquisição e cadastro', () => {
    expect(anoDeInicio(['2019-03-02', '2026-01-10T12:00:00Z'])).toBe(2019)
    expect(anoDeInicio([null, '2025-05-05T00:00:00Z'])).toBe(2025)
  })

  it('sem datas, null', () => {
    expect(anoDeInicio([])).toBeNull()
    expect(anoDeInicio([null, undefined])).toBeNull()
  })
})

describe('linhaDoPerfil', () => {
  it('monta só com o que existe', () => {
    expect(linhaDoPerfil('ana', 2019)).toBe('@ana · coleciona desde 2019')
    expect(linhaDoPerfil(null, 2019)).toBe('coleciona desde 2019')
    expect(linhaDoPerfil('ana', null)).toBe('@ana')
    expect(linhaDoPerfil(null, null)).toBe('')
  })
})

describe('lidosRecentes', () => {
  const e = (leituraId: string, itemId: string) => ({ leituraId, itemId }) as EntradaDoDiario

  it('não repete o volume relido e respeita o limite', () => {
    const lista = [e('1', 'a'), e('2', 'b'), e('3', 'a'), e('4', 'c'), e('5', 'd')]
    expect(lidosRecentes(lista, 3).map((x) => x.leituraId)).toEqual(['1', '2', '4'])
  })
})

describe('alturasDoGrafico', () => {
  it('proporcional ao mês mais cheio, com mínimo visível', () => {
    expect(alturasDoGrafico([0, 5, 10])).toEqual([6, 50, 100])
    expect(alturasDoGrafico([1, 100])).toEqual([6, 100])
    expect(alturasDoGrafico([0, 0])).toEqual([6, 6])
  })
})

describe('destaqueDoAno', () => {
  const serie = { id: 's', nome: 'Berserk', leituras: 5, volumes: 5 }

  it('junta mês e série', () => {
    expect(destaqueDoAno({ ano: 2026, mesMaisAtivo: { mes: 7, leituras: 9 }, serieMaisLida: serie })).toBe('Mês mais ativo: julho · Berserk lidera')
  })

  it('sem série ou sem leitura', () => {
    expect(destaqueDoAno({ ano: 2026, mesMaisAtivo: { mes: 1, leituras: 1 }, serieMaisLida: null })).toBe('Mês mais ativo: janeiro')
    expect(destaqueDoAno({ ano: 2026, mesMaisAtivo: null, serieMaisLida: null })).toBe('')
  })
})
