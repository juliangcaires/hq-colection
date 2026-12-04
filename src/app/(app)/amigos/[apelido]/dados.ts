import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { carregarAmigosDoAmigo, type AmigoDeAmigo } from '@/lib/amigos-de-amigo'
import { carregarFavoritosDoAmigo, type Favorito } from '@/lib/favoritos'
import { carregarResumo, type ResumoVitrine } from '@/lib/vitrine'

/** Resumo do amigo (null = não existe ou não são amigos aceitos: a página vira 404, sem distinguir os casos). */
export const lerAmigo = cache(async (apelido: string): Promise<ResumoVitrine | null> => {
  const supabase = await createClient()
  return carregarResumo(supabase, { tipo: 'amigo', apelido })
})

/** Favoritos do amigo (séries e volumes únicos; vazio sem favoritos visíveis ou se a leitura falhar: o perfil abre mesmo assim). */
export const lerFavoritosDoAmigo = cache(async (apelido: string): Promise<Favorito[]> => {
  try {
    return await carregarFavoritosDoAmigo(await createClient(), apelido)
  } catch (e) {
    console.error('[favoritos] não carregou os favoritos do amigo', e)
    return []
  }
})

/** Amigos do amigo (null = ele não mostra a lista, ou a leitura falhou: o perfil abre mesmo assim). */
export const lerAmigosDoAmigo = cache(async (apelido: string): Promise<AmigoDeAmigo[] | null> => {
  try {
    return await carregarAmigosDoAmigo(await createClient(), apelido)
  } catch (e) {
    console.error('[amigos] não carregou os amigos do amigo', e)
    return null
  }
})
