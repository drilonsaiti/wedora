"use client";

import { useTranslations } from "next-intl";
import { forwardRef, type InputHTMLAttributes } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";

import { cn } from "@/lib/utils";
import type { EventDetailsInput } from "@/schemas";

type FieldName = keyof EventDetailsInput;

/** Place, time, programme and reply deadline, in the operator's settings and on the couple's own page. */
export function EventDetailFields({ field, deadlineHint }: {
    field: (name: FieldName) => { input: UseFormRegisterReturn; error?: string };
    deadlineHint: string;
}) {
    const t = useTranslations("weddings.settingsPage.event");
    const program = field("program");

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField
                    id="venue-name"
                    label={t("venueName")}
                    placeholder={t("venueNamePlaceholder")}
                    maxLength={120}
                    error={field("venue_name").error}
                    {...field("venue_name").input}
                />
                <TextField
                    id="event-time"
                    type="time"
                    label={t("time")}
                    error={field("event_time").error}
                    {...field("event_time").input}
                />
            </div>

            <TextField
                id="venue-address"
                label={t("venueAddress")}
                placeholder={t("venueAddressPlaceholder")}
                maxLength={200}
                error={field("venue_address").error}
                {...field("venue_address").input}
            />

            <div>
                <label htmlFor="program" className="label-wedding">{t("program")}</label>
                <textarea
                    {...program.input}
                    id="program"
                    rows={5}
                    placeholder={t("programPlaceholder")}
                    maxLength={1000}
                    aria-invalid={program.error ? true : undefined}
                    aria-describedby="program-hint"
                    className="input-wedding min-h-32 resize-y py-3 leading-6"
                />
                <p
                    id="program-hint"
                    className={cn("mt-1.5 text-[11px] leading-5", program.error ? "text-destructive" : "text-muted-foreground")}
                >
                    {program.error ?? t("programHint")}
                </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField
                    id="rsvp-deadline"
                    type="date"
                    label={t("rsvpDeadline")}
                    hint={deadlineHint}
                    error={field("rsvp_deadline").error}
                    {...field("rsvp_deadline").input}
                />
            </div>
        </div>
    );
}

/** A labelled input whose hint and error are announced with it. */
const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & {
    id: string;
    label: string;
    hint?: string;
    error?: string;
}>(function TextField({ id, label, hint, error, ...input }, ref) {
    return (
        <div>
            <label htmlFor={id} className="label-wedding">{label}</label>
            <input
                type="text"
                {...input}
                ref={ref}
                id={id}
                aria-invalid={error ? true : undefined}
                aria-describedby={error || hint ? `${id}-hint` : undefined}
                className="input-wedding h-12"
            />
            {(error || hint) && (
                <p
                    id={`${id}-hint`}
                    className={cn("mt-1.5 text-[11px] leading-5", error ? "text-destructive" : "text-muted-foreground")}
                >
                    {error ?? hint}
                </p>
            )}
        </div>
    );
});
