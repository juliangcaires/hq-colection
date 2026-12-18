import { describe, expect, it } from 'vitest'
import { porcentagemLida, reguaDeFuros, saudacao, tempoNaFila, textoFuros } from '@/lib/inicio'

describe('saudacao', () => {
  it('usa a hora do fuso do app, não a do servidor', () => {
    expect(saudacao(new Date('2026-12-18T12:00:00Z'))).toBe('Bom dia')
    expect(saudacao(new Date('2026-12-18T17:00:00Z'))).toBe('Boa tarde')
    expect(saudacao(new Date('2026-12-18T23:00:00Z'))).toBe('Boa noite')
    expect(saudacao(new Date('2026-12-18T05:00:00Z'))).toBe('Boa noite')
  })
})

describe('tempoNaFila', () => {
  it('conta os dias desde a aquisição', () => {
    expect(tempoNaFila('2026-12-15', '2026-12-18')).toBe('Na fila há 3 dias')
    expect(tempoNaFila('2026-12-17', '2026-12-18')).toBe('Na fila há 1 dia')
    expect(tempoNaFila('2026-12-18', '2026-12-18')).toBe('Entrou na fila hoje')
  })

  it('sem data confiável não diz nada', () => {
    expect(tempoNaFila(null, '2026-12-18')).toBeNull()
    expect(tempoNaFila('2027-01-01', '2026-12-18')).toBeNull()
    expect(tempoNaFila('18/12/2026', '2026-12-18')).toBeNull()
  })
})

describe('reguaDeFuros', () => {
  const desenho = (faltantes: number[], total: number | null) => reguaDeFuros(faltantes, total).map((s) => (s.falta ? `-${s.numero}` : String(s.numero)))

  it('centra no primeiro furo sem passar do total', () => {
    expect(desenho([7, 8], 20)).toEqual(['5', '6', '-7', '-8', '9'])
    expect(desenho([4], 5)).toEqual(['1', '2', '3', '-4', '5'])
    expect(desenho([1], 12)).toEqual(['-1', '2', '3', '4', '5'])
  })

  it('série curta tem menos slots', () => {
    expect(desenho([2], 3)).toEqual(['1', '-2', '3'])
    expect(desenho([2], null)).toEqual(['1', '-2'])
    expect(reguaDeFuros([], 10)).toEqual([])
  })
})

describe('textos', () => {
  it('um furo diz qual, vários dizem quantos', () => {
    expect(textoFuros([4])).toBe('falta o #4')
    expect(textoFuros([4, 6, 7])).toBe('faltam #4, #6 e #7')
    expect(textoFuros([1, 2, 3, 4])).toBe('faltam 4')
  })

  it('porcentagem sem dividir por zero', () => {
    expect(porcentagemLida(142, 248)).toBe(57)
    expect(porcentagemLida(0, 0)).toBe(0)
  })
})
