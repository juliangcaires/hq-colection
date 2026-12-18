'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BarChart3, Bell, BookMarked, House, LayoutGrid, ListChecks, Newspaper, Plus, User, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { itemAtivoNaSidebar } from '@/lib/nav'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useQuickAdd } from '@/components/quick-add/quick-add-provider'
import { nomeDaConta, type ContaDoUsuario } from './conta'
import { rotuloDoContador } from './notificacoes-provider'
import { SeloDoContador } from './sino'

const PRINCIPAL = [
  { href: '/', label: 'Início', Icon: House },
  { href: '/feed', label: 'Feed', Icon: Newspaper },
  { href: '/colecao', label: 'Coleção', Icon: LayoutGrid },
  { href: '/notificacoes', label: 'Notificações', Icon: Bell },
]
const VOCE = [
  { href: '/perfil', label: 'Perfil', Icon: User },
  { href: '/diario', label: 'Diário', Icon: BookMarked },
  { href: '/estatisticas', label: 'Estatísticas', Icon: BarChart3 },
  { href: '/listas', label: 'Listas', Icon: ListChecks },
  { href: '/amigos', label: 'Amigos', Icon: Users },
]

function Item({ href, label, Icon, ativo, novos = 0 }: (typeof PRINCIPAL)[number] & { ativo: boolean; novos?: number }) {
  return (
    <Link
      href={href}
      aria-current={ativo ? 'page' : undefined}
      className={cn(
        'flex h-11 shrink-0 items-center gap-3 rounded-[10px] px-3 text-sm transition-colors',
        ativo ? 'bg-primary/20 font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      <Icon className="size-[18px]" aria-hidden />
      {label}
      {href === '/notificacoes' && <SeloDoContador className="ml-auto" />}
      {novos > 0 && (
        <span className="ml-auto text-xs font-semibold text-link tabular-nums">
          {rotuloDoContador(novos)}
          <span className="sr-only"> {novos === 1 ? 'post novo' : 'posts novos'}</span>
        </span>
      )}
    </Link>
  )
}

export function AppSidebar({ conta, novosNoFeed = 0 }: { conta: ContaDoUsuario; novosNoFeed?: number }) {
  const pathname = usePathname()
  const ativo = itemAtivoNaSidebar(pathname)
  // O layout não é refeito a cada navegação: depois de abrir o feed o contador fica zerado.
  const [viuOFeed, setViuOFeed] = useState(false)
  if (pathname === '/feed' && !viuOFeed) setViuOFeed(true)
  const { abrir } = useQuickAdd()
  const nome = nomeDaConta(conta)

  return (
    <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col gap-4 border-r border-border bg-card px-4 py-5 lg:flex">
      <Link href="/" className="shrink-0 px-2 font-heading text-[22px] font-extrabold tracking-tight text-foreground">
        Minha Coleção
      </Link>
      <Button onClick={abrir} className="h-11 w-full shrink-0 gap-2">
        <Plus className="size-4" aria-hidden />
        Adicionar item
      </Button>
      <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2">
        <nav aria-label="Navegação principal" className="flex flex-col gap-0.5">
          {PRINCIPAL.map((l) => (
            <Item key={l.href} {...l} ativo={ativo === l.href} novos={l.href === '/feed' && !viuOFeed && pathname !== '/feed' ? novosNoFeed : 0} />
          ))}
        </nav>
        <nav aria-label="Você" className="flex flex-col gap-0.5">
          <span aria-hidden className="px-3 pb-1.5 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Você
          </span>
          {VOCE.map((l) => (
            <Item key={l.href} {...l} ativo={ativo === l.href} />
          ))}
        </nav>
      </div>
      <Link href="/perfil" className="flex shrink-0 items-center gap-2.5 rounded-b-lg border-t border-border pt-3.5">
        <Avatar apelido={conta.apelido ?? conta.email} nome={conta.nome} url={conta.avatarUrl} size={40} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold text-foreground">{nome}</span>
          <span className="truncate text-xs text-muted-foreground">Ver perfil e ajustes</span>
        </span>
      </Link>
    </aside>
  )
}
