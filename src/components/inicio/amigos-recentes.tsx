import Image from 'next/image'
import Link from 'next/link'
import { Avatar } from '@/components/ui/avatar'
import { avaliacaoDoPost, chaveDoPost, tempoRelativo, urlDeCapaDoFeed, type PostDoFeed } from '@/lib/feed'
import { totalDeReacoes } from '@/lib/reacoes'
import { tituloNaLinha, verboDoPost } from '@/lib/feed-tela'

function formatarNota(nota: number): string {
  return nota.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
}

/** As últimas leituras dos amigos, uma linha cada, levando ao feed. */
export function AmigosRecentes({ posts }: { posts: PostDoFeed[] }) {
  return (
    <ul className="rounded-[14px] border border-border bg-card">
      {posts.map((post) => {
        const nome = post.nome || post.apelido || 'Alguém'
        const nota = avaliacaoDoPost(post).nota
        const capa = urlDeCapaDoFeed(post)
        const reacoes = totalDeReacoes(post.reacoes)
        return (
          <li key={chaveDoPost(post)} className="border-t border-border first:border-t-0">
            <Link href="/feed" className="flex items-center gap-3 px-3.5 py-2.5">
              <Avatar apelido={post.apelido} nome={nome} url={post.avatarUrl} size={36} />
              <span className="min-w-0 flex-1 text-[13px] leading-snug">
                <b>{nome}</b> <span className="text-muted-foreground">{verboDoPost(post)}</span> {tituloNaLinha(post)}
                {nota !== null && <span className="whitespace-nowrap"> · ★ {formatarNota(nota)}</span>}
                <span className="block text-xs text-muted-foreground">
                  {tempoRelativo(post.marcadoEm)}
                  {reacoes > 0 && ` · ${reacoes} ${reacoes === 1 ? 'reação' : 'reações'}`}
                </span>
              </span>
              <span className="relative aspect-[2/3] w-[30px] shrink-0 overflow-hidden rounded bg-surface-2">
                {capa && <Image unoptimized src={capa} alt="" fill sizes="30px" className="object-cover" />}
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
