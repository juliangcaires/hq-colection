import { z } from 'zod'
import { MAX_COMENTARIO } from '@/lib/feed'

/**
 * Texto de um comentário (feed e listas curadas). O limite conta CARACTERES, como o `char_length` do banco: um emoji
 * vale 1 (ou alguns, se for composto, como 👨‍👩‍👧), nunca as 2 unidades UTF-16 de `string.length`, `maxLength` do campo
 * ou `z.string().max()`. Nada é cortado: passou do limite, a tela avisa e não envia.
 */

export function tamanhoDoComentario(texto: string): number {
  return Array.from(texto).length
}

export const comentarioSchema = z
  .string()
  .trim()
  .min(1, 'Escreva alguma coisa para comentar.')
  .refine((t) => tamanhoDoComentario(t) <= MAX_COMENTARIO, `O comentário passa de ${MAX_COMENTARIO} caracteres.`)

/** Grade fixa do botão de emoji (o teclado do aparelho continua valendo para os outros). */
export const EMOJIS_DO_COMENTARIO = [
  '😀', '😂', '🤣', '😊', '😍', '🥰', '😘', '😎',
  '🤩', '🥳', '😉', '😅', '🙃', '🤔', '🧐', '😏',
  '😮', '😱', '🤯', '😢', '😭', '😡', '😴', '🤓',
  '👍', '👎', '👏', '🙌', '🙏', '🤝', '💪', '👀',
  '❤️', '💔', '🔥', '✨', '🎉', '⭐', '📚', '💯',
]

/** Insere `trecho` no lugar da seleção (`inicio`..`fim`, índices do campo) e diz onde o cursor fica. */
export function inserirNoTexto(texto: string, inicio: number, fim: number, trecho: string): { texto: string; cursor: number } {
  const a = Math.max(0, Math.min(inicio, texto.length))
  const b = Math.max(a, Math.min(fim, texto.length))
  return { texto: texto.slice(0, a) + trecho + texto.slice(b), cursor: a + trecho.length }
}
