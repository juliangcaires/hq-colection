import Image from 'next/image'
import Link from 'next/link'
import type { ItemDeLista } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { hrefDoItem } from '@/lib/navegacao-item'
import { SeloMelhor } from '@/components/ui/selo-melhor'
import { estaACaminho } from '@/lib/a-caminho'
import { Truck } from 'lucide-react'

const SELO =
  'absolute top-1.5 right-1.5 rounded-[4px] px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase text-primary-foreground'

/** `de`: página onde o card aparece; o item usa para o botão Voltar. `melhor`: volume marcado como melhor da série (0030). */
export function ItemCard({ item, capaUrl, de, melhor = false }: { item: ItemDeLista; capaUrl: string | null; de?: string; melhor?: boolean }) {
  // "A caminho" (0038) continua desejo no banco, mas aparece com o próprio selo: já foi comprado.
  const isACaminho = estaACaminho(item)
  const isDesejo = item.estado === 'desejo' && !isACaminho
  const isLido = item.estado === 'lido'
  const mostrarNumero = Boolean(item.serie?.tem_numeracao) && item.numero_volume !== null

  return (
    <Link href={hrefDoItem(item.id, de)} className="group flex flex-col gap-1.5">
      <div
        className={cn(
          '@container relative aspect-[2/3] overflow-hidden rounded-lg bg-card ring-1 ring-white/10 transition-shadow group-hover:ring-primary/40',
          isDesejo && 'border-2 border-dashed border-warning opacity-60',
          isACaminho && 'border-2 border-dashed border-link opacity-80',
          melhor && 'melhor-da-serie'
        )}
      >
        {capaUrl ? (
          <Image
            unoptimized
            src={capaUrl}
            alt={item.titulo}
            fill
            sizes="(max-width: 640px) 45vw, (max-width: 1024px) 22vw, 16vw"
            className="object-cover transition-transform group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col justify-end p-2 text-left">
            <span className="font-heading text-sm leading-[1.05] font-extrabold text-foreground">
              {item.titulo}
            </span>
          </div>
        )}
        {melhor && <SeloMelhor />}
        {isLido && <span className={cn(SELO, 'bg-read')}>Lido</span>}
        {isDesejo && <span className={cn(SELO, 'bg-warning')}>Desejo</span>}
        {isACaminho && (
          // Na grade estreita da série (5 colunas no celular) o texto não cabe: fica só o caminhão.
          <span className={cn(SELO, 'flex items-center bg-link whitespace-nowrap')} title="A caminho">
            <Truck className="size-3 @min-[96px]:hidden" aria-label="A caminho" />
            <span className="hidden @min-[96px]:inline">A caminho</span>
          </span>
        )}
        {/* A marca (0041), não o vínculo: o volume normal ligado a uma capa variante não ganha o selo. */}
        {item.capa_variante && (
          <span
            className="absolute bottom-1.5 left-1.5 rounded-[4px] bg-background/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase text-foreground"
            title={item.capa_variante_nome ?? undefined}
          >
            Variante
          </span>
        )}
      </div>
      <div className="flex flex-col text-[13px] leading-tight">
        <span className="truncate font-medium text-foreground">{item.titulo}</span>
        {item.serie && (
          <span className="truncate text-xs text-muted-foreground">
            {/* Só em série numerada: nas demais o número não significa ordem e só confundiria. */}
            {mostrarNumero && <span className="mr-1 font-semibold text-foreground">#{item.numero_volume}</span>}
            {item.serie.nome}
          </span>
        )}
      </div>
    </Link>
  )
}
