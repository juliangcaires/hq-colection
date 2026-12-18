'use client'

import { Checkbox } from '@/components/ui/checkbox'

/** A série não tem "crítica com spoiler": a foto da leitura dela (0048) tem a própria marca. */
export function OpcaoFotoComSpoiler({
  marcada,
  onMudar,
  desabilitado,
}: {
  marcada: boolean
  onMudar: (marcada: boolean) => void
  desabilitado?: boolean
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
      <Checkbox checked={marcada} disabled={desabilitado} onCheckedChange={(v) => onMudar(v === true)} />
      Foto com spoiler (borrada para os outros)
    </label>
  )
}
