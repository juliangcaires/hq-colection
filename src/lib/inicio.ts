/** Regras de apresentação do Início (funções puras). */

import { FUSO_DO_APP } from '@/lib/datas'

/** "Bom dia" (5h–11h), "Boa tarde" (12h–17h) ou "Boa noite", pela hora no fuso do app. */
export function saudacao(agora: Date = new Date(), fuso: string = FUSO_DO_APP): string {
  const hora = Number(new Intl.DateTimeFormat('en-GB', { timeZone: fuso, hour: '2-digit', hourCycle: 'h23' }).format(agora))
  if (hora >= 5 && hora < 12) return 'Bom dia'
  if (hora >= 12 && hora < 18) return 'Boa tarde'
  return 'Boa noite'
}

const DATA = /^\d{4}-\d{2}-\d{2}$/

/** "Na fila há 3 dias", contando da data de aquisição. `null` sem data confiável (ausente, inválida ou no futuro). */
export function tempoNaFila(dataAquisicao: string | null | undefined, hoje: string): string | null {
  if (!dataAquisicao || !DATA.test(dataAquisicao)) return null
  const dias = Math.round((Date.parse(hoje) - Date.parse(dataAquisicao)) / 86_400_000)
  if (!Number.isFinite(dias) || dias < 0) return null
  if (dias === 0) return 'Entrou na fila hoje'
  return `Na fila há ${dias} ${dias === 1 ? 'dia' : 'dias'}`
}

export type SlotDaRegua = { numero: number; falta: boolean }

/**
 * Até 5 volumes em volta do primeiro furo, para a mini-régua. `total` é o da série ou o maior número conhecido:
 * a régua nunca passa dele, para não mostrar como "tenho" um volume que talvez nem exista.
 */
export function reguaDeFuros(faltantes: number[], total: number | null, slots = 5): SlotDaRegua[] {
  if (faltantes.length === 0) return []
  const limite = Math.max(total ?? 0, faltantes[faltantes.length - 1])
  const inicio = Math.max(1, Math.min(faltantes[0] - 2, limite - slots + 1))
  const fim = Math.min(limite, inicio + slots - 1)
  const furos = new Set(faltantes)
  return Array.from({ length: fim - inicio + 1 }, (_, i) => ({ numero: inicio + i, falta: furos.has(inicio + i) }))
}

// Com um furo só mostramos QUAL volume falta (com #), com vários a quantidade: sem o # os dois casos se leem como
// quantidade ("falta 4" para o volume #4). Até 3 faltantes dá para listar todos.
export function textoFuros(faltantes: number[]): string {
  if (faltantes.length === 1) return `falta o #${faltantes[0]}`
  if (faltantes.length <= 3) {
    const nums = faltantes.map((n) => `#${n}`)
    return `faltam ${nums.slice(0, -1).join(', ')} e ${nums[nums.length - 1]}`
  }
  return `faltam ${faltantes.length}`
}

export function porcentagemLida(lidos: number, total: number): number {
  return total > 0 ? Math.round((lidos / total) * 100) : 0
}
