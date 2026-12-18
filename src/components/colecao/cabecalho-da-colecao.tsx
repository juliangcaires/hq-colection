import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { cn } from '@/lib/utils'

const ABAS = [
  { href: '/colecao', rotulo: 'Itens' },
  { href: '/series', rotulo: 'Séries' },
  { href: '/desejos', rotulo: 'Desejos' },
] as const

/** Título e abas compartilhados por Itens, Séries e Desejos. As três rotas continuam as mesmas. */
export async function CabecalhoDaColecao({
  ativa,
  contagem,
  acoes,
}: {
  ativa: (typeof ABAS)[number]['href']
  /** Ex.: "132 de 248". */
  contagem?: string
  acoes?: React.ReactNode
}) {
  const supabase = await createClient()
  // "A caminho" (0038) já foi comprado: não conta como desejo.
  const { count } = await supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'desejo').is('pedido_em', null)

  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:items-end lg:gap-x-7 lg:border-b lg:border-border">
      <h1 className="font-heading text-[28px] font-extrabold tracking-tight text-foreground lg:mb-2 lg:text-[32px]">Coleção</h1>
      {contagem && (
        <span className="text-[13px] text-muted-foreground tabular-nums lg:hidden" aria-live="polite">
          {contagem}
        </span>
      )}
      <nav aria-label="Seções da coleção" className="order-last grid w-full grid-cols-3 border-b border-border lg:order-none lg:flex lg:w-auto lg:gap-1 lg:border-0">
        {ABAS.map((a) => (
          <Link
            key={a.href}
            href={a.href}
            aria-current={a.href === ativa ? 'page' : undefined}
            className={cn(
              'flex h-11 items-center justify-center gap-1.5 px-3.5 text-sm lg:text-[15px]',
              a.href === ativa ? 'font-semibold text-foreground shadow-[inset_0_-2px_0_var(--primary)]' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {a.rotulo}
            {a.href === '/desejos' && Boolean(count) && <span className="text-[11px] font-semibold text-warning-text tabular-nums">{count}</span>}
          </Link>
        ))}
      </nav>
      {acoes && <div className="ml-auto flex items-center gap-2 lg:mb-1">{acoes}</div>}
    </header>
  )
}
