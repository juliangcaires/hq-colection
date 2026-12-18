'use client'

import { useOptimistic, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

/**
 * Os params da URL, já com a mudança que ainda está a caminho do servidor: sem isso, dois toques rápidos na folha
 * de filtros fariam o segundo apagar o primeiro. A URL continua sendo a fonte da verdade.
 */
export function useFiltros() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [pendente, startTransition] = useTransition()
  const [query, setQuery] = useOptimistic(searchParams.toString())

  function navegar(params: URLSearchParams) {
    const qs = params.toString()
    startTransition(() => {
      setQuery(qs)
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    })
  }

  return { params: new URLSearchParams(query), navegar, pendente }
}
