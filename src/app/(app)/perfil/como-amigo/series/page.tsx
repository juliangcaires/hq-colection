import { createClient } from '@/lib/supabase/server'
import { PaginaSeries } from '@/components/vitrine/paginas'
import { lerPrevia } from '../dados'

export default async function Pagina() {
  const resumo = await lerPrevia()
  if (!resumo) return null
  return <PaginaSeries supabase={await createClient()} fonte={{ tipo: 'previa' }} resumo={resumo} />
}
