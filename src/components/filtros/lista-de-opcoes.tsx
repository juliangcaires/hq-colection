'use client'

import { useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { normalizarTexto } from '@/lib/texto'
import { cn } from '@/lib/utils'
import type { Dimensao } from '@/lib/filtros-da-tela'

/** Busca + caixas de marcar com a contagem de cada opção; "qualquer/todas" quando há duas ou mais marcadas. */
export function ListaDeOpcoes({
  dimensao,
  marcadas,
  onAlternar,
  todas,
  onTodas,
  className,
  linha = 'h-11',
}: {
  dimensao: Dimensao
  marcadas: string[]
  onAlternar: (id: string) => void
  todas: boolean
  onTodas: (todas: boolean) => void
  /** Classes da área rolável. */
  className?: string
  linha?: string
}) {
  const [termo, setTermo] = useState('')
  const alvo = normalizarTexto(termo)
  // Sem resultado vai para o fim (as marcadas não): continua dando para marcar e somar a um filtro que já existe.
  const visiveis = dimensao.opcoes
    .filter((o) => !alvo || normalizarTexto(o.nome).includes(alvo))
    .sort((a, b) => Number(a.qtd === 0 && !marcadas.includes(a.id)) - Number(b.qtd === 0 && !marcadas.includes(b.id)))
  const nome = dimensao.label.toLowerCase()

  return (
    <div className="flex min-h-0 flex-col gap-1.5">
      {dimensao.aceitaTodas && marcadas.length >= 2 && (
        <div role="radiogroup" aria-label={`Combinar ${nome}`} className="flex gap-1">
          {([false, true] as const).map((valor) => (
            <button
              key={String(valor)}
              type="button"
              role="radio"
              aria-checked={todas === valor}
              onClick={() => onTodas(valor)}
              className={cn('h-9 flex-1 rounded-lg text-xs font-medium', todas === valor ? 'bg-primary/20 text-foreground' : 'text-muted-foreground')}
            >
              {valor ? 'Todas' : 'Qualquer uma'}
            </button>
          ))}
        </div>
      )}
      {dimensao.opcoes.length > 6 && (
        <Input
          type="search"
          aria-label={`Buscar ${nome}`}
          placeholder={`Buscar ${nome}…`}
          value={termo}
          onChange={(e) => setTermo(e.target.value)}
          className="h-10 rounded-[9px] bg-surface-2 text-[13px]"
        />
      )}
      <ul className={cn('flex flex-col overflow-y-auto', className)}>
        {visiveis.length === 0 && <li className="py-4 text-center text-sm text-muted-foreground">Nada encontrado</li>}
        {visiveis.map((o) => (
          <li key={o.id}>
            <label className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 text-sm hover:bg-white/[0.04]', linha)}>
              <Checkbox checked={marcadas.includes(o.id)} onCheckedChange={() => onAlternar(o.id)} />
              <span className={cn('min-w-0 flex-1 truncate', o.qtd === 0 && 'text-muted-foreground')}>{o.nome}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{o.qtd}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}
