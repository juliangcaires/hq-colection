import { createClient } from '@/lib/supabase/server'
import { PaginaRanking } from '@/components/vitrine/paginas'
import { lerLimiteRanking } from '@/lib/filtros-url'
import { lerPrevia } from '../dados'

export default async function Pagina({ searchParams }: { searchParams: Promise<{ limite?: string }> }) {
  const resumo = await lerPrevia()
  if (!resumo) return null
  return <PaginaRanking supabase={await createClient()} fonte={{ tipo: 'previa' }} resumo={resumo} limite={lerLimiteRanking((await searchParams).limite)} />
}
