import { redirect } from 'next/navigation'
import { AmigosDeAmigo } from '@/components/amigos/amigos-de-amigo'
import { createClient } from '@/lib/supabase/server'
import { FaixaFavoritos } from '@/components/favoritos/faixa-favoritos'
import { PaginaColecao } from '@/components/vitrine/paginas'
import { SECOES_DA_VITRINE } from '@/components/vitrine/vitrine-nav'
import { lerLimite } from '@/lib/filtros-url'
import { lerAmigo, lerAmigosDoAmigo, lerFavoritosDoAmigo } from './dados'

export default async function PaginaInicialDoAmigo({ params, searchParams }: { params: Promise<{ apelido: string }>; searchParams: Promise<{ limite?: string }> }) {
  const { apelido } = await params
  const resumo = await lerAmigo(apelido)
  if (!resumo) return null

  const amigos = await lerAmigosDoAmigo(apelido)
  const listaDeAmigos = amigos && <AmigosDeAmigo nome={resumo.nome} lista={amigos} />

  if (!resumo.escopo.includes('colecao')) {
    const primeira = SECOES_DA_VITRINE.find((s) => resumo.escopo.includes(s.requer) && s.sufixo !== '')
    // Sem a coleção, a página inicial só fica de pé se tiver gente na lista de amigos; senão vai para a primeira seção.
    if (primeira && !amigos?.length) redirect(`/amigos/${apelido}${primeira.sufixo}`)
    return (
      <>
        {!primeira && <p className="text-sm text-muted-foreground">Seu amigo ainda não liberou nenhuma seção.</p>}
        {listaDeAmigos}
      </>
    )
  }
  const favoritos = await lerFavoritosDoAmigo(apelido)
  const base = `/amigos/${resumo.apelido ?? apelido}`
  return (
    <>
      {/* Favoritos só aqui, na página principal do perfil (as subpáginas não carregam). Série abre a página da série na vitrine do amigo; volume único fica sem link (a página do item é só do dono). */}
      <FaixaFavoritos favoritos={favoritos} hrefDoFavorito={(f) => (f.origem === 'serie' ? `${base}/serie/${f.id}` : null)} />
      {listaDeAmigos}
      <PaginaColecao supabase={await createClient()} fonte={{ tipo: 'amigo', apelido }} resumo={resumo} limite={lerLimite((await searchParams).limite)} />
    </>
  )
}
