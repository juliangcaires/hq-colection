'use client'

import { useState } from 'react'
import Image from 'next/image'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Foto anexada à crítica (0043). Com spoiler, quem não é o autor vê a foto BORRADA, com um botão para revelar (a
 * mesma ideia do cartão recolhido da crítica). O autor vê normal. Sem foto, o post não muda nada.
 */
export function FotoDaCritica({
  src,
  spoiler,
  proprio,
  className,
}: {
  src: string
  spoiler: boolean
  proprio: boolean
  className?: string
}) {
  const [revelada, setRevelada] = useState(false)
  const borrada = spoiler && !proprio && !revelada

  return (
    <div className={cn('relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-surface-2', className)}>
      <Image
        unoptimized
        src={src}
        alt={borrada ? '' : 'Foto da crítica'}
        fill
        sizes="(min-width: 768px) 560px, 100vw"
        className={cn('object-cover transition-[filter] duration-300', borrada && 'scale-110 blur-2xl')}
      />
      {borrada && (
        <button
          type="button"
          onClick={() => setRevelada(true)}
          className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/30 text-sm font-medium text-white focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <TriangleAlert className="size-5" aria-hidden />
          Foto com spoiler · toque para ver
        </button>
      )}
      {spoiler && proprio && (
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-4xl bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
          <TriangleAlert className="size-3" aria-hidden />
          spoiler
        </span>
      )}
    </div>
  )
}
