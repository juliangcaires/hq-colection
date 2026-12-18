'use client'

import { useState } from 'react'
import Image from 'next/image'
import { Maximize2, TriangleAlert } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/**
 * Foto anexada à leitura (0043), em pé (4:5); tocar abre a imagem inteira. Com spoiler, quem não é o autor vê a foto
 * BORRADA até revelar. O autor vê normal. `revelada`/`onRevelar` deixam o post revelar foto e crítica de uma vez.
 */
export function FotoDaCritica({
  src,
  spoiler,
  proprio,
  className,
  revelada,
  onRevelar,
  rotuloRevelar = 'Ver foto',
  selo,
}: {
  src: string
  spoiler: boolean
  proprio: boolean
  className?: string
  revelada?: boolean
  onRevelar?: () => void
  rotuloRevelar?: string
  /** Ex.: "#7" numa foto de lote. */
  selo?: string
}) {
  const [aqui, setAqui] = useState(false)
  const [ampliada, setAmpliada] = useState(false)
  const borrada = spoiler && !proprio && !(revelada ?? aqui)

  return (
    <div className={cn('relative aspect-[4/5] w-full overflow-hidden rounded-xl bg-surface-2', className)}>
      <Image
        unoptimized
        src={src}
        alt={borrada ? '' : 'Foto da leitura'}
        fill
        sizes="(min-width: 1024px) 320px, 100vw"
        className={cn('object-cover transition-[filter] duration-300', borrada && 'scale-110 blur-2xl')}
      />
      {borrada ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/30 px-4 text-center">
          <p className="flex items-center gap-1.5 text-sm font-medium text-white">
            <TriangleAlert className="size-5" aria-hidden />
            Foto com spoiler
          </p>
          <button
            type="button"
            onClick={() => (onRevelar ? onRevelar() : setAqui(true))}
            className="h-11 rounded-full border border-border-strong bg-background/80 px-4 text-[13px] font-semibold text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {rotuloRevelar}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAmpliada(true)}
          aria-label="Ampliar a foto"
          className="absolute inset-0 flex items-end justify-end p-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span aria-hidden className="flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">
            <Maximize2 className="size-3.5" />
            <span className="lg:hidden">Toque para ampliar</span>
            <span className="hidden lg:inline">Ampliar</span>
          </span>
        </button>
      )}
      {selo && <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-xs font-bold text-white">{selo}</span>}
      {spoiler && proprio && (
        <span className={cn('pointer-events-none absolute top-2 inline-flex items-center gap-1 rounded-4xl bg-black/60 px-2 py-0.5 text-xs font-medium text-white', selo ? 'right-2' : 'left-2')}>
          <TriangleAlert className="size-3" aria-hidden />
          spoiler
        </span>
      )}

      <Dialog open={ampliada} onOpenChange={setAmpliada}>
        <DialogContent className="max-w-[calc(100vw-1rem)] bg-background p-2 sm:max-w-2xl">
          <DialogTitle className="sr-only">Foto da leitura</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element -- imagem inteira, na proporção original, da rota autorizada */}
          <img src={src} alt="Foto da leitura" className="max-h-[85dvh] w-full rounded-lg object-contain" />
        </DialogContent>
      </Dialog>
    </div>
  )
}
