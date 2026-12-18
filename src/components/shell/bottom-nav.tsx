'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { House, LayoutGrid, Newspaper, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { abaAtiva, type Aba } from '@/lib/nav'
import { Avatar } from '@/components/ui/avatar'
import { useQuickAdd } from '@/components/quick-add/quick-add-provider'
import type { ContaDoUsuario } from './conta'

function ItemDaBarra({ href, label, ativo, children }: { href: Aba; label: string; ativo: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={ativo ? 'page' : undefined}
      className={cn(
        'flex min-h-13 min-w-0 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
        ativo ? 'font-semibold text-foreground' : 'text-muted-foreground'
      )}
    >
      <span className={cn('flex items-center rounded-[14px] px-4', href === '/perfil' ? 'py-0.5' : 'py-1', ativo && 'bg-primary/20')}>{children}</span>
      {label}
    </Link>
  )
}

export function BottomNav({ conta }: { conta: ContaDoUsuario }) {
  const aba = abaAtiva(usePathname())
  const { abrir } = useQuickAdd()
  const icone = 'size-[22px]'

  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(var(--nav-h)+env(safe-area-inset-bottom))] grid-cols-5 items-start border-t border-border bg-card/90 px-1 pt-1.5 backdrop-blur-xl lg:hidden"
    >
      <ItemDaBarra href="/" label="Início" ativo={aba === '/'}>
        <House className={icone} aria-hidden />
      </ItemDaBarra>
      <ItemDaBarra href="/colecao" label="Coleção" ativo={aba === '/colecao'}>
        <LayoutGrid className={icone} aria-hidden />
      </ItemDaBarra>
      <button
        type="button"
        onClick={abrir}
        aria-label="Adicionar item"
        className="-mt-4 flex size-14 items-center justify-center justify-self-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/40 transition-transform active:scale-95"
      >
        <Plus className="size-[26px]" strokeWidth={2.6} aria-hidden />
      </button>
      <ItemDaBarra href="/feed" label="Feed" ativo={aba === '/feed'}>
        <Newspaper className={icone} aria-hidden />
      </ItemDaBarra>
      <ItemDaBarra href="/perfil" label="Perfil" ativo={aba === '/perfil'}>
        <span aria-hidden className="flex">
          <Avatar apelido={conta.apelido ?? conta.email} nome={conta.nome} url={conta.avatarUrl} size={26} />
        </span>
      </ItemDaBarra>
    </nav>
  )
}
