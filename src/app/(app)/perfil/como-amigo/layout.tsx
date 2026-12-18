import Link from 'next/link'
import { Eye } from 'lucide-react'
import { lerPrevia } from './dados'
import { Avatar } from '@/components/ui/avatar'
import { VitrineNav } from '@/components/vitrine/vitrine-nav'

export const metadata = { title: 'Ver como amigo' }

export default async function LayoutDaPrevia({ children }: { children: React.ReactNode }) {
  const resumo = await lerPrevia()

  return (
    <div className="flex flex-col gap-5">
      <Link href="/perfil" className="flex min-h-11 w-fit items-center text-sm text-muted-foreground hover:text-foreground">
        ← Perfil
      </Link>
      <p className="flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/15 p-3 text-sm">
        <Eye className="size-5 shrink-0 text-link" aria-hidden />
        <span>
          É assim que os seus amigos veem a sua coleção.{' '}
          <Link href="/amigos" className="text-link underline underline-offset-2">
            Mudar o que aparece
          </Link>
        </span>
      </p>
      {resumo ? (
        <>
          <header className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <Avatar apelido={resumo.apelido} nome={resumo.nome} url={resumo.avatar_url} size={56} />
              <div className="min-w-0">
                <h1 className="font-heading text-[28px] leading-tight font-extrabold tracking-tight text-foreground lg:text-[36px]">{resumo.nome}</h1>
                {resumo.apelido && <p className="text-sm text-muted-foreground">@{resumo.apelido}</p>}
              </div>
            </div>
            <VitrineNav base="/perfil/como-amigo" escopo={resumo.escopo} />
          </header>
          {children}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Os amigos te encontram pelo apelido.{' '}
          <Link href="/configuracoes#perfil" className="text-link underline underline-offset-2">
            Escolha o seu
          </Link>{' '}
          para ver esta página.
        </p>
      )}
    </div>
  )
}
