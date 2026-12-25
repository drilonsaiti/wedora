import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";

type Props = {
    children: ReactNode;
    params: Promise<{ locale: string; weddingId: string }>;
};

/*
 * Access is checked by the admin layout and again by every page, which also
 * answers 404 when the wedding does not exist.
 */
export default async function WeddingAdminLayout({ children, params }: Props) {
    if (!z.string().uuid().safeParse((await params).weddingId).success) notFound();
    return children;
}
