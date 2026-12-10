"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { eraseWedding } from "@/actions/wedding";
import { ConfirmationModal } from "@/components/ui/confirmation-modal";
import { useRouter } from "@/lib/navigation";

export function WeddingDataControls({ weddingId, slug }: { weddingId: string; slug: string | null }) {
    const t = useTranslations("weddings.privacy");
    const common = useTranslations("common");
    const router = useRouter();
    const [open, setOpen] = useState(false);

    return (
        <section className="space-y-3 rounded-xl border border-border/70 p-4">
            <h2 className="font-medium">{t("title")}</h2>
            <div className="flex flex-wrap gap-3">
                <a className="btn-secondary" href={`/api/admin/weddings/${weddingId}/data`}>{t("export")}</a>
                {slug && <button type="button" className="btn-secondary text-destructive" onClick={() => setOpen(true)}>{t("erase")}</button>}
            </div>
            {slug && <ConfirmationModal
                open={open}
                onOpenChange={setOpen}
                title={t("erase")}
                description={t("eraseDescription", { slug })}
                cancelLabel={common("cancel")}
                confirmLabel={t("erase")}
                variant="destructive"
                onConfirm={async () => {
                    const result = await eraseWedding(weddingId, slug);
                    if (!result.success) {
                        toast.error(t("eraseFailed"));
                        return;
                    }
                    router.replace("/admin/weddings");
                    router.refresh();
                }}
            />}
        </section>
    );
}
