import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { cn } from '@/lib/utils'

const ABAS = [
  { href: '/colecao', rotulo: 'Itens' },
  { href: '/series', rotulo: 'Séries' },
  { href: '/desejos', rotulo: 'Desejos' },
] as const

/** Navegação compartilhada entre Itens, Séries e Desejos. As três rotas continuam as mesmas. */
export async function AbasDaColecao({ ativa }: { ativa: (typeof ABAS)[number]['href'] }) {
  const supabase = await createClient()
  // "A caminho" (0038) já foi comprado: não conta como desejo.
  const { count } = await supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'desejo').is('pedido_em', null)

  return (
    <nav aria-label="Seções da coleção" className="flex gap-1 border-b border-border">
      {ABAS.map((a) => (
        <Link
          key={a.href}
          href={a.href}
          aria-current={a.href === ativa ? 'page' : undefined}
          className={cn(
            'flex h-11 flex-1 items-center justify-center gap-1.5 px-3.5 text-[15px] lg:flex-none',
            a.href === ativa ? 'font-semibold text-foreground shadow-[inset_0_-2px_0_var(--primary)]' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {a.rotulo}
          {a.href === '/desejos' && Boolean(count) && <span className="text-xs font-semibold text-warning-text tabular-nums">{count}</span>}
        </Link>
      ))}
    </nav>
  )
}
