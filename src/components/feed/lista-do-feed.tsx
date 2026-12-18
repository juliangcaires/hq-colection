'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ListChecks, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PostDoFeed } from '@/components/feed/post-do-feed'
import { definirOcultosDoFeed, maisPosts, tirarPostDoFeed } from '@/app/(app)/feed/actions'
import { aplicarFotoNosPosts, chaveDoPost, reinserirPost, TAMANHO_PAGINA_FEED, tituloDoOculto, type OcultoDoFeed, type PostDoFeed as Post } from '@/lib/feed'
import { desembrulhar } from '@/lib/resultado'
import { agruparPorDia, filtrarPosts, type FiltroDoFeed } from '@/lib/feed-tela'
import type { ResumoDeLista } from '@/lib/listas'

/** Com um filtro ligado, busca mais páginas sozinho até juntar isto (ou chegar ao teto de páginas). */
const MINIMO_FILTRADO = 5
const PAGINAS_AUTOMATICAS = 5

/**
 * Posts já carregados no servidor + "Ver mais" (paginado pelo instante da marcação do último post).
 * "Tirar do feed" tira o card inteiro, avisa com "Desfazer" e guarda o que saiu na lista "Tirados do feed",
 * de onde dá para recolocar depois.
 */
export function ListaDoFeed({
  iniciais,
  ocultosIniciais,
  listas,
  hoje,
  filtro,
  apelido,
}: {
  iniciais: Post[]
  ocultosIniciais: OcultoDoFeed[]
  /** Listas que os amigos mexeram há pouco: entram na linha do tempo como um cartão pequeno. */
  listas: ResumoDeLista[]
  hoje: string
  filtro: FiltroDoFeed
  /** Só os posts de um amigo. */
  apelido: string | null
}) {
  const router = useRouter()
  const [posts, setPosts] = useState(iniciais)
  const [ocultos, setOcultos] = useState(ocultosIniciais)
  const [acabou, setAcabou] = useState(iniciais.length < TAMANHO_PAGINA_FEED)
  const [pendente, startTransition] = useTransition()
  // Quantas páginas já foram buscadas sozinhas para o filtro atual.
  const automaticas = useRef({ filtro: '', n: 0 })

  const visiveis = filtrarPosts(posts, filtro, apelido)
  const filtrando = filtro !== 'tudo' || apelido !== null
  const faltam = filtrando && !acabou && !pendente && visiveis.length < MINIMO_FILTRADO
  const chaveDoFiltro = `${filtro}:${apelido ?? ''}`

  useEffect(() => {
    if (!faltam) return
    if (automaticas.current.filtro !== chaveDoFiltro) automaticas.current = { filtro: chaveDoFiltro, n: 0 }
    if (automaticas.current.n >= PAGINAS_AUTOMATICAS) return
    automaticas.current.n++
    carregarMais()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faltam, chaveDoFiltro, posts.length])

  // Listas só na visão "tudo", e dentro do período já carregado (senão furariam a fila do "Ver mais").
  const maisAntigo = posts[posts.length - 1]?.marcadoEm ?? ''
  const linha = [
    ...visiveis.map((post) => ({ quando: post.marcadoEm, post, lista: null })),
    ...(filtrando ? [] : listas.filter((l) => acabou || l.atualizadaEm >= maisAntigo)).map((lista) => ({ quando: lista.atualizadaEm, post: null, lista })),
  ].sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando))
  const dias = agruparPorDia(linha, (e) => e.quando, hoje)

  function carregarMais() {
    const ultimo = posts[posts.length - 1]
    if (!ultimo) return
    startTransition(async () => {
      try {
        const novos = desembrulhar(await maisPosts(ultimo.marcadoEm))
        setPosts((atual) => [...atual, ...novos.filter((n) => !atual.some((a) => chaveDoPost(a) === chaveDoPost(n)))])
        if (novos.length < TAMANHO_PAGINA_FEED) setAcabou(true)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Não foi possível carregar mais')
      }
    })
  }

  async function tirar(post: Post) {
    const varios = post.qtd > 1 && !post.releitura
    try {
      const ids = desembrulhar(await tirarPostDoFeed(post.itemId, varios))
      const saiu = new Set(ids)
      const removidos = posts.filter((p) => saiu.has(p.itemId))
      const oculto: OcultoDoFeed = { itemIds: ids, serieNome: post.serieNome, titulo: post.titulo, numeroVolume: post.numeroVolume, qtd: ids.length, marcadoEm: post.marcadoEm }
      setPosts((atual) => atual.filter((p) => !saiu.has(p.itemId)))
      setOcultos((atual) => [oculto, ...atual])
      toast(varios ? `Tirei do feed o post com ${ids.length} volumes. A nota e a crítica continuam nos itens.` : 'Tirei do feed. A nota e a crítica continuam no seu item.', {
        duration: 10_000,
        action: { label: 'Desfazer', onClick: () => void desfazer(ids, removidos) },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível tirar do feed')
    }
  }

  async function desfazer(ids: string[], removidos: Post[]) {
    try {
      desembrulhar(await definirOcultosDoFeed(ids, false))
      setPosts((atual) => removidos.reduce(reinserirPost, atual))
      setOcultos((atual) => atual.filter((o) => !o.itemIds.some((id) => ids.includes(id))))
      toast.success('Voltou para o feed.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível desfazer')
    }
  }

  function recolocar(o: OcultoDoFeed) {
    startTransition(async () => {
      try {
        desembrulhar(await definirOcultosDoFeed(o.itemIds, false))
        setOcultos((atual) => atual.filter((x) => x !== o))
        toast.success('Voltou para o feed.')
        router.refresh() // traz o post de volta na lista
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Não foi possível recolocar no feed')
      }
    })
  }

  return (
    <div className="flex flex-col gap-3.5">
      {linha.length === 0 && !pendente && (
        <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {posts.length === 0
            ? 'Nada por aqui ainda. Quando você ou um amigo marcar uma leitura (com o feed ligado), ela aparece aqui.'
            : 'Nada com esse filtro nas leituras carregadas.'}
        </p>
      )}
      {dias.map((grupo) => (
        <section key={grupo.dia} aria-label={grupo.rotulo} className="flex flex-col gap-3.5">
          <h2 className="mt-1 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{grupo.rotulo}</h2>
          {grupo.itens.map((e) =>
            e.post ? (
              <PostDoFeed key={chaveDoPost(e.post)} post={e.post} onOcultar={tirar} onFoto={(m) => setPosts((atual) => aplicarFotoNosPosts(atual, m))} />
            ) : (
              <CartaoDeLista key={e.lista!.id} lista={e.lista!} />
            )
          )}
        </section>
      ))}
      {!acabou && (
        <Button type="button" variant="outline" onClick={carregarMais} disabled={pendente} className="self-center">
          {pendente ? 'Carregando…' : 'Ver mais'}
        </Button>
      )}
      {ocultos.length > 0 && (
        <details className="rounded-2xl border border-border bg-card p-4">
          <summary className="cursor-pointer text-sm font-medium text-foreground">Tirados do feed ({ocultos.length})</summary>
          <p className="mt-2 text-xs text-muted-foreground">Os amigos não veem estes posts. A nota e a crítica continuam nos itens. Recolocar devolve o post ao feed.</p>
          <ul className="mt-3 flex flex-col gap-2">
            {ocultos.map((o) => (
              <li key={o.itemIds.join(',')} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{tituloDoOculto(o)}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => recolocar(o)} disabled={pendente} aria-label={`Recolocar no feed: ${tituloDoOculto(o)}`}>
                  <Undo2 aria-hidden /> Recolocar
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function CartaoDeLista({ lista }: { lista: ResumoDeLista }) {
  const obras = `${lista.qtd} ${lista.qtd === 1 ? 'obra' : 'obras'}`
  const reacoes = lista.curtidas > 0 ? ` · ${lista.curtidas} ${lista.curtidas === 1 ? 'reação' : 'reações'}` : ''
  return (
    <article className="flex items-center gap-3 rounded-[18px] border border-dashed border-border-strong bg-card px-3.5 py-3">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-chart-5/15 text-chart-5">
        <ListChecks className="size-5" />
      </span>
      <p className="min-w-0 flex-1 text-[13px] leading-snug">
        <b>{lista.nome || lista.apelido || 'Alguém'}</b> <span className="text-muted-foreground">atualizou a lista</span> {lista.titulo}
        <span className="block text-muted-foreground">
          {obras}
          {reacoes}
        </span>
      </p>
      <Link href={`/listas/${lista.id}`} className="flex min-h-11 items-center text-[13px] text-link">
        Abrir
      </Link>
    </article>
  )
}
