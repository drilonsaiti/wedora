import {ReactNode} from 'react'
import {notFound} from 'next/navigation'
import {redirect} from '@/lib/navigation'
import {createClient} from '@/lib/supabase/server'

type Props = {
    children: ReactNode
    params: Promise<{ locale: string; weddingId: string }>
}

export default async function WeddingAdminLayout({children, params}: Props) {
    const {locale, weddingId} = await params

    const supabase = await createClient()

    const {data: {user}} = await supabase.auth.getUser()
    if (!user) {
        return redirect({href: '/admin/login', locale})
    }

    const {data: admin} = await supabase
        .from('admins')
        .select('id')
        .eq('id', user.id)
        .single()

    if (!admin) return redirect({href: '/admin/unauthorized', locale})

    const {data: wedding, error} = await supabase
        .from('weddings')
        .select('id')
        .eq('id', weddingId)
        .single()

    if (error && error.code !== 'PGRST116') {
        console.error('Wedding lookup failed:', error.code)
    }
    if (error || !wedding) notFound()

    return (
        <>{children}</>
    )
}