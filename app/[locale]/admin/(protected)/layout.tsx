import type { ReactNode } from "react";

import { requireOperatorPage } from "@/lib/operator-page";
import { AdminNavBar } from "@/components/admin/admin-nav-bar";

interface AdminLayoutProps {
    children: ReactNode;
    params: Promise<{
        locale: string;
    }>;
}

export default async function AdminLayout({
                                              children,
                                              params,
                                          }: AdminLayoutProps) {
    const { locale } = await params;

    const { user } = await requireOperatorPage(locale);

    return (
        <div className="relative min-h-screen bg-background">
            <div
                aria-hidden
                className="pointer-events-none fixed inset-0 print:hidden"
            >
                <div className="absolute left-1/2 top-[-320px] h-[680px] w-[920px] -translate-x-1/2 rounded-full bg-[hsl(var(--blush))]/15 blur-[150px]" />
            </div>

            <AdminNavBar adminEmail={user.email ?? ""} />

            <div className="relative z-10">{children}</div>
        </div>
    );
}
