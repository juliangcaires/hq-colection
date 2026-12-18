'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { MarcarLidoDialog } from '@/components/itens/marcar-lido-dialog'
import { NaoSeiOQueLer } from '@/components/itens/nao-sei-o-que-ler'

/** O primeiro da fila em destaque: ler agora ou sortear outra coisa. */
export function ProximaLeitura({ itemId, titulo, capaUrl, detalhe }: { itemId: string; titulo: string; capaUrl: string | null; detalhe: string }) {
  const router = useRouter()
  const [marcando, setMarcando] = useState(false)

  return (
    <section aria-label="Próxima leitura" className="flex gap-3.5 rounded-[18px] border border-border bg-card p-3.5">
      <Link href={`/item/${itemId}?de=%2F`} aria-label={titulo} className="relative aspect-[2/3] w-24 shrink-0 self-start overflow-hidden rounded-lg bg-surface-2 shadow-[0_10px_24px_rgba(0,0,0,.45)]">
        {capaUrl && <Image unoptimized src={capaUrl} alt="" fill sizes="96px" className="object-cover" />}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-[11px] font-bold tracking-[0.08em] text-link uppercase">Próxima leitura</span>
        <h2 className="line-clamp-3 font-heading text-xl leading-tight font-extrabold text-foreground">{titulo}</h2>
        {detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}
        <div className="mt-auto flex gap-2 pt-1">
          <Button className="h-11 flex-1 rounded-xl bg-success text-primary-foreground hover:bg-success/90" onClick={() => setMarcando(true)}>
            Li hoje
          </Button>
          <NaoSeiOQueLer compacto />
        </div>
      </div>
      <MarcarLidoDialog itemId={itemId} titulo={titulo} open={marcando} onOpenChange={setMarcando} onDone={() => router.refresh()} />
    </section>
  )
}
