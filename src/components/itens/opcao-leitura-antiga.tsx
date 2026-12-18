'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'

/**
 * "Leitura antiga": registra a leitura (data, nota e crítica) sem criar post no feed dos amigos (0047).
 * Sempre começa desmarcada: publicar continua sendo o padrão.
 */
export function OpcaoLeituraAntiga({
  marcada,
  onMudar,
  desabilitado,
  className,
}: {
  marcada: boolean
  onMudar: (marcada: boolean) => void
  desabilitado?: boolean
  className?: string
}) {
  return (
    <label className={cn('flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground', className)}>
      <Checkbox checked={marcada} disabled={desabilitado} onCheckedChange={(v) => onMudar(v === true)} />
      Leitura antiga — não publicar no feed
    </label>
  )
}
