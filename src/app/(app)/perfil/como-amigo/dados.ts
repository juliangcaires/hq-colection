import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { carregarResumo, type ResumoVitrine } from '@/lib/vitrine'

/** A própria vitrine com o escopo dos amigos (0049). Null = ainda não há perfil (sem apelido não existe amizade). */
export const lerPrevia = cache(async (): Promise<ResumoVitrine | null> => carregarResumo(await createClient(), { tipo: 'previa' }))
