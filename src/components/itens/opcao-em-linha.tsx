import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'

/** Linha de opção de um formulário de leitura: título, explicação e a caixa à direita. */
export function OpcaoEmLinha({
  titulo,
  descricao,
  marcada,
  onMudar,
  desabilitado,
  className,
}: {
  titulo: string
  descricao: string
  marcada: boolean
  onMudar: (marcada: boolean) => void
  desabilitado?: boolean
  className?: string
}) {
  return (
    <label className={cn('flex min-h-12 cursor-pointer items-center justify-between gap-3 border-t border-border py-1.5 text-sm text-foreground', className)}>
      <span className="flex flex-col">
        {titulo}
        <span className="text-xs text-muted-foreground">{descricao}</span>
      </span>
      <Checkbox className="size-5" checked={marcada} disabled={desabilitado} onCheckedChange={(v) => onMudar(v === true)} />
    </label>
  )
}
