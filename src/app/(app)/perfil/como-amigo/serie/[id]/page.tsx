import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PaginaSerie } from '@/components/vitrine/paginas'
import { uuidOuNull } from '@/lib/filtros-url'
import { lerPrevia } from '../../dados'

export default async function PaginaDaSerie({ params }: { params: Promise<{ id: string }> }) {
  const serieId = uuidOuNull((await params).id)
  if (!serieId) notFound()
  const resumo = await lerPrevia()
  if (!resumo) return null
  const pagina = await PaginaSerie({ supabase: await createClient(), fonte: { tipo: 'previa' }, resumo, serieId })
  if (!pagina) notFound()
  return pagina
}
