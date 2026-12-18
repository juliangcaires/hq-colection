import { createClient } from '@/lib/supabase/server'
import { PaginaLidos } from '@/components/vitrine/paginas'
import { lerLimite } from '@/lib/filtros-url'
import { lerPrevia } from '../dados'

export default async function Pagina({ searchParams }: { searchParams: Promise<{ limite?: string }> }) {
  const resumo = await lerPrevia()
  if (!resumo) return null
  return <PaginaLidos supabase={await createClient()} fonte={{ tipo: 'previa' }} resumo={resumo} limite={lerLimite((await searchParams).limite)} />
}
