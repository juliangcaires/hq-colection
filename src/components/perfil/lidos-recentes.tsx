import Image from 'next/image'
import Link from 'next/link'
import { Estrelas } from '@/components/ui/estrelas'
import { tituloDoVolume } from '@/components/estatisticas/blocos'
import { hrefDoItem } from '@/lib/navegacao-item'
import type { EntradaDoDiario } from '@/lib/diario'

/** Carrossel com as últimas leituras; `capas` é o mapa caminho -> URL. */
export function LidosRecentes({ entradas, capas }: { entradas: EntradaDoDiario[]; capas: Map<string, string> }) {
  if (entradas.length === 0) return null
  return (
    <section aria-label="Lidos recentemente" className="flex min-w-0 flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-[19px] font-bold">Lidos recentemente</h2>
        <Link href="/diario" className="flex min-h-11 items-center text-sm text-link hover:underline">
          Diário
        </Link>
      </div>
      <ul className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 lg:mx-0 lg:px-0">
        {entradas.map((e) => {
          const capa = e.capaUrl ? capas.get(e.capaUrl) : undefined
          const titulo = tituloDoVolume(e)
          return (
            <li key={e.leituraId} className="flex w-[92px] shrink-0 flex-col gap-1">
              <Link href={hrefDoItem(e.itemId, '/perfil')} className="flex flex-col gap-1 rounded-lg">
                <span className="relative block aspect-[2/3] overflow-hidden rounded-lg bg-card ring-1 ring-white/10">
                  {capa && <Image unoptimized src={capa} alt="" fill sizes="92px" className="object-cover" />}
                </span>
                <span className="truncate text-xs font-semibold">{titulo}</span>
              </Link>
              {e.nota !== null && <Estrelas valor={e.nota} tamanho={12} mostrarValor={false} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
