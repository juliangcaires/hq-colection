import Image from 'next/image'
import Link from 'next/link'
import { BarChart3, BookMarked, ChevronRight, HandHelping, ListChecks, Settings, Trophy, Users } from 'lucide-react'
import { signOut } from '../actions'
import { createClient } from '@/lib/supabase/server'
import { urlsDeCapas } from '@/lib/supabase/capas'
import { urlDeAvatarValida } from '@/lib/avatar'
import { carregarDiario } from '@/lib/diario'
import { carregarEstatisticasDaPagina } from '@/lib/estatisticas-pagina'
import { carregarMeusFavoritos } from '@/lib/favoritos'
import { hrefDoItem } from '@/lib/navegacao-item'
import { anoDeInicio, lidosRecentes, linhaDoPerfil } from '@/lib/perfil'
import { Avatar } from '@/components/ui/avatar'
import { FaixaFavoritos } from '@/components/favoritos/faixa-favoritos'
import { BotaoCompartilhar } from '@/components/perfil/botao-compartilhar'
import { CardDoAno } from '@/components/perfil/card-do-ano'
import { LidosRecentes } from '@/components/perfil/lidos-recentes'
import { nomeDaConta } from '@/components/shell/conta'
import { cn } from '@/lib/utils'

export const metadata = { title: 'Perfil' }

const ATALHOS = [
  { href: '/diario', label: 'Diário', Icon: BookMarked, cor: 'bg-success/15 text-success-text' },
  { href: '/estatisticas', label: 'Estatísticas', Icon: BarChart3, cor: 'bg-primary/15 text-link' },
  { href: '/ranking', label: 'Ranking', Icon: Trophy, cor: 'bg-warning/15 text-warning-text' },
  { href: '/listas', label: 'Listas', Icon: ListChecks, cor: 'bg-chart-5/15 text-chart-5' },
  { href: '/amigos', label: 'Amigos', Icon: Users, cor: 'bg-primary/15 text-link' },
  { href: '/emprestimos', label: 'Empréstimos', Icon: HandHelping, cor: 'bg-warning/15 text-warning-text' },
]
const LINKS = [
  { href: '/tags', label: 'Tags' },
  { href: '/importar', label: 'Importar e exportar' },
  { href: '/configuracoes', label: 'Configurações' },
]

const BOTAO_DO_TOPO = 'flex size-11 items-center justify-center rounded-full bg-background/60 text-foreground'
const BOTAO_SECUNDARIO = 'flex h-11 flex-1 items-center justify-center rounded-xl border border-border-strong bg-surface-2 text-sm font-medium text-foreground'

export default async function PerfilPage() {
  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  const userId = claims?.claims.sub
  const email = typeof claims?.claims.email === 'string' ? claims.claims.email : undefined

  const [
    { data: perfil },
    { data: link },
    { count: itens },
    { count: lidos },
    { count: series },
    { data: amizades },
    { data: primeiraAquisicao },
    { data: primeiroCadastro },
    { data: capasRecentes },
    favoritos,
    { estatisticas, semNenhumaLeitura },
    diario,
  ] = await Promise.all([
    supabase.from('perfis').select('apelido, nome_exibicao, avatar_url').eq('user_id', userId ?? '').maybeSingle(),
    supabase.from('compartilhamentos').select('token').eq('user_id', userId ?? '').is('revogado_em', null).maybeSingle(),
    // Mesmos recortes do Início: na estante = comprado + lido; variante (outra capa) não conta em lidos.
    supabase.from('itens').select('id', { count: 'exact', head: true }).in('estado', ['comprado', 'lido']),
    supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'lido').is('variante_de', null),
    supabase.from('series').select('id', { count: 'exact', head: true }),
    supabase.rpc('amigos_listar'),
    supabase.from('itens').select('data_aquisicao').not('data_aquisicao', 'is', null).order('data_aquisicao').limit(1),
    supabase.from('itens').select('created_at').order('created_at').limit(1),
    supabase.from('itens').select('capa_url').neq('estado', 'desejo').not('capa_url', 'is', null).order('created_at', { ascending: false }).limit(6),
    carregarMeusFavoritos(supabase),
    carregarEstatisticasDaPagina(supabase, undefined),
    carregarDiario(supabase),
  ])

  const conta = { email, apelido: perfil?.apelido ?? null, nome: perfil?.nome_exibicao ?? null, avatarUrl: urlDeAvatarValida(perfil?.avatar_url) }
  const amigos = ((amizades ?? []) as { direcao: string }[]).filter((a) => a.direcao === 'amigo').length
  const desde = anoDeInicio([primeiraAquisicao?.[0]?.data_aquisicao, primeiroCadastro?.[0]?.created_at])
  const recentes = lidosRecentes(diario, 8)
  const capaMap = urlsDeCapas([...(capasRecentes ?? []).map((c) => c.capa_url as string), ...recentes.map((e) => e.capaUrl)])
  const faixa = (capasRecentes ?? []).map((c) => capaMap.get(c.capa_url as string)).filter((u): u is string => Boolean(u))

  const numeros = [
    { valor: itens ?? 0, rotulo: (itens ?? 0) === 1 ? 'item' : 'itens', href: '/colecao' },
    { valor: lidos ?? 0, rotulo: (lidos ?? 0) === 1 ? 'lido' : 'lidos', href: '/colecao?estado=lido' },
    { valor: series ?? 0, rotulo: (series ?? 0) === 1 ? 'série' : 'séries', href: '/series' },
    { valor: amigos, rotulo: amigos === 1 ? 'amigo' : 'amigos', href: '/amigos' },
  ]

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-6">
      <div className="relative -mx-5 -mt-3 overflow-hidden lg:mx-0 lg:mt-0 lg:rounded-2xl">
        {faixa.length > 0 && (
          <div aria-hidden className="absolute inset-x-0 top-0 grid h-[150px] rotate-[-4deg] scale-[1.12] grid-cols-6 gap-1.5 px-1.5 opacity-45">
            {faixa.map((url, i) => (
              <span key={i} className="relative overflow-hidden rounded-md">
                <Image unoptimized src={url} alt="" fill sizes="(max-width: 640px) 18vw, 110px" className="object-cover" />
              </span>
            ))}
          </div>
        )}
        <div aria-hidden className="absolute inset-x-0 top-[70px] h-[90px] bg-linear-to-b from-transparent to-background" />

        <div className="relative flex justify-end gap-1.5 px-3 pt-3">
          <BotaoCompartilhar token={link?.token ?? null} className={BOTAO_DO_TOPO} />
          <Link href="/configuracoes" aria-label="Configurações" className={BOTAO_DO_TOPO}>
            <Settings className="size-5" aria-hidden />
          </Link>
        </div>

        <div className="relative flex flex-col gap-3.5 px-5 pt-[34px] lg:px-0">
          <div className="flex items-end gap-3.5">
            <Avatar apelido={conta.apelido ?? conta.email} nome={conta.nome} url={conta.avatarUrl} size={84} className="ring-4 ring-background" />
            <div className="flex min-w-0 flex-col pb-1.5">
              <h1 className="font-heading text-[28px] leading-[1.05] font-extrabold tracking-tight break-words">{nomeDaConta(conta)}</h1>
              <span className="text-sm text-muted-foreground">{linhaDoPerfil(conta.apelido, desde)}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <Link href="/configuracoes#perfil" className={BOTAO_SECUNDARIO}>
              Editar perfil
            </Link>
            <Link href="/perfil/como-amigo" className={BOTAO_SECUNDARIO}>
              Ver como amigo
            </Link>
          </div>
          <ul className="grid grid-cols-4 rounded-[14px] border border-border bg-card py-3">
            {numeros.map((n, i) => (
              <li key={n.href} className={cn(i > 0 && 'border-l border-border')}>
                <Link href={n.href} className="flex min-h-11 flex-col items-center justify-center">
                  <span className="font-heading text-[22px] leading-none font-extrabold tabular-nums">{n.valor}</span>
                  <span className="mt-1 text-xs text-muted-foreground">{n.rotulo}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <FaixaFavoritos
        favoritos={favoritos}
        hrefDoFavorito={(f) => (f.origem === 'serie' ? `/serie/${f.id}` : hrefDoItem(f.id, '/perfil'))}
        acao={{ href: '/configuracoes#favoritos', rotulo: favoritos.length > 0 ? 'Trocar' : 'Escolher' }}
      />

      {!semNenhumaLeitura && <CardDoAno estatisticas={estatisticas} />}

      <LidosRecentes entradas={recentes} capas={capaMap} />

      <nav aria-label="Atalhos" className="grid grid-cols-3 gap-2.5">
        {ATALHOS.map(({ href, label, Icon, cor }) => (
          <Link key={href} href={href} className="flex min-h-[84px] flex-col justify-between gap-2 rounded-[14px] border border-border bg-card p-3">
            <span className={cn('flex size-[30px] items-center justify-center rounded-lg', cor)}>
              <Icon className="size-[18px]" aria-hidden />
            </span>
            <span className="text-[13px] font-medium break-words">{label}</span>
          </Link>
        ))}
      </nav>

      <ul className="border-t border-border">
        {LINKS.map((l) => (
          <li key={l.href} className="border-b border-border">
            <Link href={l.href} className="flex h-[50px] items-center justify-between text-[15px]">
              {l.label}
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
        <li>
          <form action={signOut}>
            <button className="h-[50px] w-full text-left text-[15px] text-danger-soft-text">Sair da conta</button>
          </form>
        </li>
      </ul>
    </div>
  )
}
