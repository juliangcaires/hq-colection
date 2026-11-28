'use client'

import { useId, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

// Estado de recolhida guardado no aparelho. Sem localStorage (aba privada, bloqueado), fica expandida e não lembra.
const ouvintes = new Set<() => void>()
function assinar(fn: () => void) {
  ouvintes.add(fn)
  window.addEventListener('storage', fn)
  return () => {
    ouvintes.delete(fn)
    window.removeEventListener('storage', fn)
  }
}
function lerRecolhida(chave: string): boolean {
  try {
    return localStorage.getItem(chave) === '1'
  } catch {
    return false
  }
}
function gravarRecolhida(chave: string, recolhida: boolean) {
  try {
    if (recolhida) localStorage.setItem(chave, '1')
    else localStorage.removeItem(chave)
  } catch {}
  ouvintes.forEach((fn) => fn())
}

/**
 * Seção com o cabeçalho que recolhe/expande o conteúdo (padrão: expandida). O cabeçalho é um botão dentro do `h2`, com
 * chevron e `aria-expanded`; recolhida, só ele aparece. O estado fica no `localStorage` do aparelho, na `chave` dada.
 */
export function SecaoRecolhivel({
  chave,
  titulo,
  extra,
  className,
  children,
}: {
  chave: string
  /** Conteúdo do `h2` (ícone + título). */
  titulo: ReactNode
  /** O que continua visível recolhida, ao lado do título (contagem, atrasados). */
  extra?: ReactNode
  className?: string
  children: ReactNode
}) {
  const recolhida = useSyncExternalStore(assinar, () => lerRecolhida(chave), () => false)
  const idConteudo = useId()

  return (
    <section className={cn('flex flex-col', recolhida ? 'gap-0' : 'gap-3', className)}>
      <h2 className="font-heading text-[19px] font-bold text-foreground">
        <button
          type="button"
          aria-expanded={!recolhida}
          aria-controls={idConteudo}
          onClick={() => gravarRecolhida(chave, !recolhida)}
          className="-m-1 flex w-[calc(100%+0.5rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-lg p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2">{titulo}</span>
          {extra}
          <ChevronDown
            className={cn('ml-auto size-5 shrink-0 text-muted-foreground transition-transform', recolhida && '-rotate-90')}
            aria-hidden
          />
        </button>
      </h2>
      <div id={idConteudo} hidden={recolhida}>
        {children}
      </div>
    </section>
  )
}
