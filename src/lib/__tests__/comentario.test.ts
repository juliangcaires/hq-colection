import { describe, expect, it } from 'vitest'
import { comentarioSchema, EMOJIS_DO_COMENTARIO, inserirNoTexto, tamanhoDoComentario } from '@/lib/comentario'
import { MAX_COMENTARIO } from '@/lib/feed'

describe('limite do comentário com emoji (mesma conta do char_length do banco)', () => {
  it('conta caracteres, não unidades UTF-16', () => {
    expect('😀'.length).toBe(2)
    expect(tamanhoDoComentario('😀')).toBe(1)
    expect(tamanhoDoComentario('oi 👍🏽')).toBe(5) // o tom de pele é um segundo caractere
    expect(tamanhoDoComentario('🇧🇷')).toBe(2)
  })

  it(`aceita ${MAX_COMENTARIO} emojis e recusa um a mais, sem cortar nada`, () => {
    const cheio = '😀'.repeat(MAX_COMENTARIO)
    expect(comentarioSchema.parse(cheio)).toBe(cheio)
    expect(comentarioSchema.safeParse(`${cheio}😀`).success).toBe(false)
    expect(comentarioSchema.safeParse('a'.repeat(MAX_COMENTARIO + 1)).success).toBe(false)
    expect(comentarioSchema.safeParse('   ').success).toBe(false)
  })

  it('emoji composto passa inteiro', () => {
    const t = 'Família 👨‍👩‍👧‍👦 ❤️'
    expect(comentarioSchema.parse(`  ${t}  `)).toBe(t)
  })
})

describe('inserirNoTexto', () => {
  it('insere no cursor, substitui a seleção e devolve a posição depois do emoji', () => {
    expect(inserirNoTexto('ab', 1, 1, '🔥')).toEqual({ texto: 'a🔥b', cursor: 3 })
    expect(inserirNoTexto('abcd', 1, 3, '🔥')).toEqual({ texto: 'a🔥d', cursor: 3 })
    expect(inserirNoTexto('', 0, 0, '🔥')).toEqual({ texto: '🔥', cursor: 2 })
    expect(inserirNoTexto('ab', 99, 99, 'x')).toEqual({ texto: 'abx', cursor: 3 })
  })

  it('a grade tem de 30 a 40 emojis, sem repetir', () => {
    expect(EMOJIS_DO_COMENTARIO.length).toBeGreaterThanOrEqual(30)
    expect(EMOJIS_DO_COMENTARIO.length).toBeLessThanOrEqual(40)
    expect(new Set(EMOJIS_DO_COMENTARIO).size).toBe(EMOJIS_DO_COMENTARIO.length)
  })
})
