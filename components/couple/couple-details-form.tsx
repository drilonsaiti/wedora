"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ExternalLink, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { saveEventDetailsAction } from "@/actions/couple";
import { EventDetailFields } from "@/components/event-detail-fields";
import { changedValues } from "@/lib/changed-values";
import { formatDay } from "@/lib/dates";
import { Link } from "@/lib/navigation";
import { getValidationMessage } from "@/lib/validation";
import { type EventDetailsInput, eventDetailsSchema } from "@/schemas";

/** Couples fill in what their guests see about the day. Saving sends only what they changed. */
export function CoupleDetailsForm({ weddingId, name, date, slug, details }: {
    weddingId: string;
    name: string;
    date: string | null;
    slug: string | null;
    details: Required<EventDetailsInput>;
}) {
    const t = useTranslations("couple.details");
    const tv = useTranslations("validation");
    const locale = useLocale();
    const [stored, setStored] = useState<EventDetailsInput>(details);
    const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<EventDetailsInput>({
        resolver: zodResolver(eventDetailsSchema(date)),
        defaultValues: stored,
    });

    const save = async (values: EventDetailsInput) => {
        const changes = changedValues(stored, values);
        const saved = !Object.keys(changes).length ||
            await saveEventDetailsAction(weddingId, changes).then(({ success }) => success, () => false);
        if (!saved) {
            toast.error(t("failed"));
            return;
        }
        setStored(values);
        toast.success(t("saved"));
    };

    return (
        <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-10">
            <h1 className="font-serif text-4xl font-light tracking-[-0.025em] text-foreground sm:text-5xl">{t("title")}</h1>
            <p className="mt-3 text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
                {name}{date && `, ${formatDay(locale, date)}`}
            </p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{t("description")}</p>

            <form onSubmit={handleSubmit(save)} className="mt-6 rounded-[1.5rem] border border-border/70 bg-card p-5 sm:p-7">
                <EventDetailFields
                    field={(field) => ({
                        input: register(field),
                        error: getValidationMessage(errors[field], { validation: tv }),
                    })}
                    deadlineHint={t("deadlineHint")}
                />

                <div className="mt-6 flex flex-wrap gap-2">
                    <button type="submit" disabled={isSubmitting} className="btn-primary min-h-11 disabled:opacity-60">
                        {isSubmitting && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
                        {t("save")}
                    </button>
                    {slug && (
                        <Link href={`/${slug}`} target="_blank" className="btn-secondary min-h-11">
                            <ExternalLink aria-hidden className="h-4 w-4" />
                            {t("preview")}
                        </Link>
                    )}
                </div>
            </form>

            <p className="mt-4 text-xs leading-5 text-muted-foreground">{t("fixed")}</p>
        </main>
    );
}
