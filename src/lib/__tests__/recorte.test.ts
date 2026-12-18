import { describe, expect, it } from 'vitest'
import { arrastar, retanguloDoRecorte, SEM_AJUSTE } from '@/lib/recorte'

describe('retanguloDoRecorte', () => {
  it('foto deitada: corta os lados, centrado', () => {
    expect(retanguloDoRecorte(2000, 1000, SEM_AJUSTE)).toEqual({ sx: 600, sy: 0, sw: 800, sh: 1000 })
  })

  it('foto muito alta: corta em cima e embaixo', () => {
    expect(retanguloDoRecorte(800, 2000, SEM_AJUSTE)).toEqual({ sx: 0, sy: 500, sw: 800, sh: 1000 })
  })

  it('zoom aproxima e a posição nunca sai da foto', () => {
    expect(retanguloDoRecorte(800, 1000, { zoom: 2, x: 9, y: -1 })).toEqual({ sx: 400, sy: 0, sw: 400, sh: 500 })
    expect(retanguloDoRecorte(800, 1000, { zoom: 99, x: 0, y: 0 }).sw).toBeCloseTo(800 / 3)
  })
})

describe('arrastar', () => {
  it('arrastar para a direita mostra o que está à esquerda', () => {
    // Quadro de 200 px mostra 800 px da foto: 1 px de dedo = 4 px de foto; a folga horizontal é de 1200 px.
    expect(arrastar(SEM_AJUSTE, 75, 0, 2000, 1000, 200).x).toBeCloseTo(0.25)
  })

  it('eixo sem folga não se move', () => {
    expect(arrastar(SEM_AJUSTE, 0, 50, 2000, 1000, 200).y).toBe(0.5)
  })
})
