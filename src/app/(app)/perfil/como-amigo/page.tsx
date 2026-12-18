import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { FaixaFavoritos } from '@/components/favoritos/faixa-favoritos'
import { PaginaColecao } from '@/components/vitrine/paginas'
import { carregarFavoritosDaPrevia } from '@/lib/favoritos'
import { lerLimite } from '@/lib/filtros-url'
import { SECOES_DA_VITRINE } from '@/lib/vitrine-secoes'
import { lerPrevia } from './dados'

export default async function PaginaInicialDaPrevia({ searchParams }: { searchParams: Promise<{ limite?: string }> }) {
  const resumo = await lerPrevia()
  if (!resumo) return null

  if (!resumo.escopo.includes('colecao')) {
    const primeira = SECOES_DA_VITRINE.find((s) => resumo.escopo.includes(s.requer) && s.sufixo !== '')
    if (primeira) redirect(`/perfil/como-amigo${primeira.sufixo}`)
    return <p className="text-sm text-muted-foreground">Você não está compartilhando nenhuma seção com os amigos.</p>
  }
  const supabase = await createClient()
  const favoritos = await carregarFavoritosDaPrevia(supabase)
  return (
    <>
      <FaixaFavoritos favoritos={favoritos} hrefDoFavorito={(f) => (f.origem === 'serie' ? `/perfil/como-amigo/serie/${f.id}` : null)} />
      <PaginaColecao supabase={supabase} fonte={{ tipo: 'previa' }} resumo={resumo} limite={lerLimite((await searchParams).limite)} />
    </>
  )
}
