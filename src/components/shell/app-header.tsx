'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Search } from 'lucide-react'
import { Sino } from './sino'

/** Cabeçalho do celular. Início, Feed e Perfil têm o próprio topo, então aqui some. */
export function AppHeader() {
  const pathname = usePathname()
  if (pathname === '/' || pathname === '/feed' || pathname === '/perfil') return null

  return (
    <header className="flex items-center justify-between px-5 pt-3 lg:hidden">
      <Link href="/" className="font-heading text-[22px] font-extrabold tracking-tight text-foreground">
        Minha Coleção
      </Link>
      <div className="flex items-center gap-1">
        <Link href="/colecao" aria-label="Buscar na coleção" className="flex size-11 items-center justify-center rounded-full text-foreground">
          <Search className="size-5" aria-hidden />
        </Link>
        <Sino />
      </div>
    </header>
  )
}
