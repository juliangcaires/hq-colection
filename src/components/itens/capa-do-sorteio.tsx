'use client'

import { useState } from 'react'
import Image from 'next/image'
import { Dices } from 'lucide-react'
import type { SugestaoDeLeitura } from '@/lib/sorteio-leitura'
import { cn } from '@/lib/utils'

/** A capa de um candidato; sem capa (ou se ela não carregar), um cartão com o título. */
export function CapaDoSorteio({ sugestao, tamanho, className }: { sugestao: SugestaoDeLeitura; tamanho: number; className?: string }) {
  const [quebrada, setQuebrada] = useState<string | null>(null)
  const capa = sugestao.capaUrl && sugestao.capaUrl !== quebrada ? sugestao.capaUrl : null

  return (
    <div className={cn('relative aspect-[2/3] shrink-0 overflow-hidden rounded-lg bg-card ring-1 ring-white/10', className)}>
      {capa ? (
        <Image
          unoptimized
          loading="eager"
          src={capa}
          alt=""
          fill
          sizes={`${tamanho}px`}
          className="object-cover"
          onError={() => setQuebrada(capa)}
        />
      ) : (
        <div className="flex h-full w-full flex-col justify-between gap-1 bg-linear-to-br from-primary/45 to-card p-2">
          <Dices aria-hidden className="size-5 text-foreground/70" />
          <span className="line-clamp-4 font-heading text-sm leading-tight font-extrabold break-words text-foreground">
            {sugestao.titulo}
          </span>
        </div>
      )}
    </div>
  )
}
