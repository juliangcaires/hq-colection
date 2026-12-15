'use client'

import { useState } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/** Só o que o filtro precisa da opção — `TagLite` e `{ id, nome }` de série satisfazem os dois. */
export type Opcao = { id: string; nome: string }

export type ModoDeCombinacao = 'qualquer' | 'todas'

/**
 * Filtro em combobox (digitável) para uma lista já carregada em memória — a
 * filtragem por digitação é a do cmdk, sem ida ao servidor. Serve tanto para
 * tags quanto para séries.
 */
export function OpcaoFilter({
  label,
  options,
  selectedIds,
  onChange,
  multiple,
  /** Rótulo do item que limpa a seleção (ex. "Todas séries"). Só faz sentido em single. */
  limparLabel,
  /** Resolve o rótulo do trigger. Útil quando `options` está filtrada por outro
   *  filtro (cascata) e a opção selecionada pode não estar mais na lista. */
  nomeSelecionado,
  /** Modo de combinação de uma seleção múltipla: "qualquer" (OU, padrão) ou "todas" (E). Sem `onModoChange`, não aparece. */
  modo = 'qualquer',
  onModoChange,
}: {
  label: string
  options: Opcao[]
  selectedIds: string[]
  onChange: (ids: string[]) => void
  multiple: boolean
  limparLabel?: string
  nomeSelecionado?: (id: string) => string | undefined
  modo?: ModoDeCombinacao
  onModoChange?: (modo: ModoDeCombinacao) => void
}) {
  const [open, setOpen] = useState(false)

  if (options.length === 0 && selectedIds.length === 0) return null

  const selected = options.filter((o) => selectedIds.includes(o.id))
  const primeiroNome =
    selected[0]?.nome ?? (selectedIds[0] ? nomeSelecionado?.(selectedIds[0]) : undefined)

  // Uma escolha mostra o nome; várias mostram quantas (e "todas" quando o modo exige todas).
  const triggerLabel =
    selectedIds.length === 0
      ? label
      : selectedIds.length === 1
        ? (primeiroNome ?? label)
        : `${label}: ${selectedIds.length}${modo === 'todas' ? ' (todas)' : ''}`

  function toggle(id: string) {
    if (multiple) {
      onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id])
    } else {
      onChange(selectedIds.includes(id) ? [] : [id])
      setOpen(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          buttonVariants({ variant: 'outline' }),
          'h-11 shrink-0 justify-start rounded-full px-3.5 font-normal',
          selectedIds.length > 0 ? 'border-primary bg-primary/15 hover:bg-primary/20' : 'bg-card'
        )}
      >
        {triggerLabel}
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <Command>
          {multiple && onModoChange && selectedIds.length >= 2 && (
            <div role="radiogroup" aria-label={`Combinar ${label.toLowerCase()}`} className="flex gap-1 border-b border-border p-1.5">
              {(
                [
                  ['qualquer', 'Qualquer uma'],
                  ['todas', 'Todas'],
                ] as const
              ).map(([valor, rotulo]) => (
                <button
                  key={valor}
                  type="button"
                  role="radio"
                  aria-checked={modo === valor}
                  onClick={() => onModoChange(valor)}
                  className={cn(
                    'h-8 flex-1 rounded-md text-xs font-medium',
                    modo === valor ? 'bg-primary/15 text-foreground' : 'text-muted-foreground hover:bg-surface-2'
                  )}
                >
                  {rotulo}
                </button>
              ))}
            </div>
          )}
          <CommandInput placeholder={`Buscar ${label.toLowerCase()}...`} />
          <CommandList>
            <CommandEmpty>Nada encontrado</CommandEmpty>
            <CommandGroup>
              {multiple && selectedIds.length > 0 && (
                <CommandItem value="__limpar__" onSelect={() => onChange([])}>
                  Limpar seleção
                </CommandItem>
              )}
              {limparLabel && !multiple && (
                <CommandItem
                  value={limparLabel}
                  onSelect={() => {
                    onChange([])
                    setOpen(false)
                  }}
                >
                  {selectedIds.length === 0 ? '✓ ' : ''}
                  {limparLabel}
                </CommandItem>
              )}
              {options.map((o) => (
                <CommandItem key={o.id} value={o.nome} onSelect={() => toggle(o.id)}>
                  {selectedIds.includes(o.id) ? '✓ ' : ''}
                  {o.nome}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
