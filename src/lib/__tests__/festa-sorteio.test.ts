import { describe, expect, it } from 'vitest'
import { FRASES_DO_SORTEIO, gerarConfete, sortearFrase } from '@/lib/festa-sorteio'

describe('sortearFrase', () => {
  it('não repete a frase anterior', () => {
    for (const anterior of FRASES_DO_SORTEIO) {
      for (const x of [0, 0.5, 0.999]) {
        const frase = sortearFrase(anterior, () => x)
        expect(FRASES_DO_SORTEIO).toContain(frase)
        expect(frase).not.toBe(anterior)
      }
    }
  })
})

describe('gerarConfete', () => {
  it('gera a quantidade pedida, sempre subindo antes de cair', () => {
    for (const x of [0, 0.999]) {
      const papeis = gerarConfete(12, () => x)
      expect(papeis).toHaveLength(12)
      for (const p of papeis) {
        expect(p.sobe).toBeLessThan(0)
        expect(p.duracao).toBeGreaterThan(0)
      }
    }
  })
})
