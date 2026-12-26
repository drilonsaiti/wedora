"use client";

import type { input as ZodInput } from "zod";

import { type CSSProperties, type ReactNode, useEffect, useState } from "react";

import {
    ArrowLeft,
    ArrowRight,
    CalendarDays,
    Check,
    Clock,
    Copy,
    CreditCard,
    ImageUp,
    KeyRound,
    Loader2,
    Mail,
    MapPin,
    Package,
    Palette,
    Save,
    Settings2,
    ShieldCheck,
    Users,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { localeNames, locales, type Locale } from "@/lib/i18n";
import {useForm, useWatch} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { updateWedding } from "@/actions/wedding";
import { EventDetailFields } from "@/components/event-detail-fields";
import { ColorPicker } from "@/components/ui/color-picker";
import { changedValues } from "@/lib/changed-values";
import { formatDay } from "@/lib/dates";
import { Link } from "@/lib/navigation";
import { generateWeddingTheme } from "@/lib/theme";
import { albumEndsOn, retentionAfterChange } from "@/lib/plan-check";
import { ADDON_IDS, getWeddingEntitlements, isPlanId, PLAN_IDS, type AddonId, type PlanId } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { editWeddingSchema, type EditWeddingInput } from "@/schemas";
import type { Database } from "@/types/database";

/*
 * Everything this form shows. All fields are required on purpose: a page
 * that forgets to load one would show a default instead of the real value.
 * That once reset the plan of a wedding to Basic and shortened how long its
 * photos were kept. Saving sends only the fields that were changed.
 */
type WeddingSettings = Pick<Database["public"]["Tables"]["wedding_settings"]["Row"],
    | "theme_hue" | "enable_find_seat" | "enable_photo_upload" | "auto_approve_uploads" | "notification_locale"
    | "venue_name" | "venue_address" | "event_time" | "program" | "rsvp_deadline" | "enable_reminders"
    | "photo_retention_days"
>;

export interface Wedding {
    id: string;
    groom_name: string | null;
    bride_name: string | null;
    groom_email: string | null;
    bride_email: string | null | undefined;
    wedding_date: string | null;
    slug: string | null;
    plan: string | null;
    addons: string[] | null;

    wedding_settings: WeddingSettings | null;
}

interface Credential {
    email: string;
    password: string;
    role: "groom" | "bride";
}

interface EditWeddingFormProps {
    wedding: Wedding;

    /*
     * When true, the form is being rendered
     * inside a Modal.
     */
    modal?: boolean;

    /*
     * Called after a successful normal save.
     * We intentionally do not call it when
     * credentials/errors need to remain visible.
     */
    onSuccess?: () => void;
}

export function EditWeddingForm({
                                    wedding,
                                    modal = false,
                                    onSuccess,
                                }: EditWeddingFormProps) {
    const t = useTranslations("weddings.settingsPage");

    const tw = useTranslations("weddings");

    const tc = useTranslations("common");

    const tv = useTranslations("validation");

    const locale = useLocale();

    const [saved, setSaved] = useState(false);

    const [serverError, setServerError] = useState<string | null>(null);

    const [newCredentials, setNewCredentials] = useState<
        Credential[] | undefined
    >(undefined);

    const [failedEmails, setFailedEmails] = useState<string[] | undefined>(
        undefined,
    );

    const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

    const settings = wedding.wedding_settings;

    // What the database holds, as far as this form knows. Saving sends the difference.
    const [stored, setStored] = useState<EditWeddingInput>(() => ({
        groom_name: wedding.groom_name ?? "",
        bride_name: wedding.bride_name ?? "",
        groom_email: wedding.groom_email ?? "",
        bride_email: wedding.bride_email ?? "",
        wedding_date: wedding.wedding_date ?? "",
        theme_hue: settings?.theme_hue ?? 355,
        enable_find_seat: settings?.enable_find_seat ?? true,
        enable_photo_upload: settings?.enable_photo_upload ?? true,
        auto_approve_uploads: settings?.auto_approve_uploads ?? false,
        plan: isPlanId(wedding.plan) ? wedding.plan : "basic",
        addons: (wedding.addons as AddonId[] | null) ?? [],
        notification_locale: (locales as readonly string[]).includes(settings?.notification_locale ?? "")
            ? settings?.notification_locale as Locale
            : "en",
        venue_name: settings?.venue_name ?? "",
        venue_address: settings?.venue_address ?? "",
        // Postgres returns "16:00:00"; the time field wants "16:00".
        event_time: settings?.event_time?.slice(0, 5) ?? "",
        program: settings?.program ?? "",
        rsvp_deadline: settings?.rsvp_deadline ?? "",
        enable_reminders: settings?.enable_reminders ?? true,
    }));

    const {
        register,
        handleSubmit,
        control,
        setValue,
        formState: { errors, isSubmitting },
    } = useForm<ZodInput<typeof editWeddingSchema>, unknown, EditWeddingInput>({
        resolver: zodResolver(editWeddingSchema),
        defaultValues: stored,
    });

    const [
        themeHue,
        groomName,
        brideName,
        selectedPlan,
        selectedAddons = [],
        weddingDate,
    ] = useWatch({
        control,
        name: [
            "theme_hue",
            "groom_name",
            "bride_name",
            "plan",
            "addons",
            "wedding_date",
        ],
    });

    const previewTheme = generateWeddingTheme(themeHue);

    // The same calculation as on the server, so the date shown is the date that is saved.
    const planChanged = selectedPlan !== stored.plan || String(selectedAddons) !== String(stored.addons);
    const keptDays = settings?.photo_retention_days ?? 90;
    const photosEndOn = /^\d{4}-\d{2}-\d{2}$/.test(weddingDate) && albumEndsOn(weddingDate, retentionAfterChange({
        storageDays: planChanged ? getWeddingEntitlements(selectedPlan, selectedAddons).storageDays : keptDays,
        weddingDate,
        before: { weddingDate: wedding.wedding_date, days: keptDays },
    }));

    const toggleAddon = (addon: AddonId) => {
        setValue(
            "addons",
            selectedAddons.includes(addon)
                ? selectedAddons.filter((a) => a !== addon)
                : [...selectedAddons, addon],
            { shouldValidate: true },
        );
    };

    /*
     * Reset visual "saved" status.
     */
    useEffect(() => {
        if (!saved) {
            return;
        }

        const timeout = window.setTimeout(() => {
            setSaved(false);
        }, 2500);

        return () => window.clearTimeout(timeout);
    }, [saved]);

    const onSubmit = async (data: EditWeddingInput) => {
        setSaved(false);
        setServerError(null);
        setNewCredentials(undefined);
        setFailedEmails(undefined);

        try {
            const changes = changedValues(stored, data);

            if (Object.keys(changes).length === 0) {
                setSaved(true);
                onSuccess?.();

                return;
            }

            const result = await updateWedding(wedding.id, changes);

            if (!result.success) {
                setServerError(result.error ?? t("saveFailed"));

                return;
            }

            setStored(data);

            const credentials = result.credentials ?? [];

            const failed = result.failedEmails ?? [];

            setSaved(true);

            setNewCredentials(credentials);

            setFailedEmails(failed);

            /*
             * Important:
             *
             * If passwords were generated,
             * keep the modal open so the admin
             * can copy them.
             *
             * Same when account creation failed.
             */
            const needsAttention = credentials.length > 0 || failed.length > 0;

            if (onSuccess && !needsAttention) {
                onSuccess();
            }
        } catch (error) {
            console.error("Update wedding error:", error);

            setServerError(t("saveFailed"));
        }
    };

    const handleCopy = async (text: string, index: number) => {
        try {
            await navigator.clipboard.writeText(text);

            setCopiedIndex(index);

            window.setTimeout(() => {
                setCopiedIndex(null);
            }, 2000);
        } catch (error) {
            console.error("Clipboard error:", error);
        }
    };

    const weddingName =
        [groomName, brideName].filter(Boolean).join(" & ") ||
        wedding.slug ||
        tw("title");

    return (
        <>
            {/* =====================================
                BACK
                Only on standalone settings page.
            ===================================== */}
            {!modal && (
                <Link
                    href={`/admin/weddings/${wedding.id}`}
                    className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.6} />

                    {t("backToWedding")}
                </Link>
            )}

            {/* =====================================
                HEADER
            ===================================== */}
            <header className={cn(modal ? "mb-7 pr-10" : "mb-8")}>
                <div className="mb-3 flex items-center gap-2">
                    <Settings2
                        className="h-3.5 w-3.5 text-[hsl(var(--primary))]"
                        strokeWidth={1.6}
                    />

                    <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-[hsl(var(--primary))]">
                        {t("eyebrow")}
                    </p>
                </div>

                <h1
                    className={cn(
                        "font-serif font-light tracking-[-0.025em] text-foreground",
                        modal ? "text-3xl sm:text-4xl" : "text-4xl sm:text-5xl",
                    )}
                >
                    {t("title")}
                </h1>

                <p className="mt-3 text-sm font-medium text-foreground">
                    {weddingName}
                </p>

                <p className="mt-1.5 max-w-xl text-sm leading-6 text-muted-foreground">
                    {t("description")}
                </p>
            </header>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
                {/* =====================================
                    COUPLE
                ===================================== */}
                <SettingsSection icon={Users} title={t("coupleDetails")} modal={modal}>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <FormField
                            label={tw("groomName")}
                            error={translateValidation(errors.groom_name?.message, tv)}
                        >
                            <input
                                {...register("groom_name")}
                                type="text"
                                className="input-wedding h-12"
                            />
                        </FormField>

                        <FormField
                            label={tw("brideName")}
                            error={translateValidation(errors.bride_name?.message, tv)}
                        >
                            <input
                                {...register("bride_name")}
                                type="text"
                                className="input-wedding h-12"
                            />
                        </FormField>
                    </div>
                </SettingsSection>

                {/* =====================================
                    ACCOUNTS
                ===================================== */}
                <SettingsSection icon={Mail} title={t("accounts")} modal={modal}>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <FormField
                            label={t("groomEmail")}
                            error={translateValidation(errors.groom_email?.message, tv)}
                        >
                            <input
                                {...register("groom_email")}
                                type="email"
                                autoComplete="off"
                                className="input-wedding h-12"
                            />
                        </FormField>

                        <FormField
                            label={t("brideEmail")}
                            optional
                            optionalLabel={tc("optional")}
                            error={translateValidation(errors.bride_email?.message, tv)}
                        >
                            <input
                                {...register("bride_email")}
                                type="email"
                                autoComplete="off"
                                className="input-wedding h-12"
                            />
                        </FormField>
                    </div>

                    <div className="mt-4">
                        <FormField label={tw("notificationLocale")}>
                            <select
                                {...register("notification_locale")}
                                aria-label={tw("notificationLocale")}
                                aria-describedby="notification-locale-hint"
                                className="input-wedding h-12 bg-background text-foreground"
                            >
                                {locales.map((code) => (
                                    <option key={code} value={code}>
                                        {localeNames[code]}
                                    </option>
                                ))}
                            </select>
                        </FormField>
                        <p id="notification-locale-hint" className="mt-1.5 text-[10px] leading-5 text-muted-foreground">
                            {tw("notificationLocaleHint")}
                        </p>
                    </div>

                    <div className="mt-4 rounded-xl bg-secondary/35 px-4 py-3">
                        <p className="text-[10px] leading-5 text-muted-foreground">
                            {t("emailNotice")}
                        </p>
                    </div>
                </SettingsSection>

                {/* =====================================
                    WEDDING DETAILS
                ===================================== */}
                <SettingsSection
                    icon={CalendarDays}
                    title={t("weddingDetails")}
                    modal={modal}
                >
                    <FormField
                        label={tw("date")}
                        error={translateValidation(errors.wedding_date?.message, tv)}
                    >
                        <input
                            {...register("wedding_date")}
                            type="date"
                            className="input-wedding h-12"
                        />
                    </FormField>

                    {wedding.slug && (
                        <div className="mt-4">
                            <p className="label-wedding">{t("publicUrl")}</p>

                            <div className="rounded-xl border border-border/70 bg-secondary/30 px-4 py-3">
                                <p className="font-mono text-xs text-muted-foreground">
                                    /{wedding.slug}
                                </p>
                            </div>
                        </div>
                    )}
                </SettingsSection>

                {/* =====================================
                    EVENT DETAILS
                    Shown to guests on the wedding page
                    and on their personal link.
                ===================================== */}
                <SettingsSection icon={Clock} title={t("event.title")} modal={modal}>
                    <p className="mb-4 text-xs leading-5 text-muted-foreground">
                        {t("event.description")} {t("event.coupleCanEdit")}
                    </p>

                    <EventDetailFields
                        field={(name) => ({
                            input: register(name),
                            error: translateValidation(errors[name]?.message, tv),
                        })}
                        deadlineHint={t("event.rsvpDeadlineHint")}
                    />

                    <div className="mt-4">
                        <FeatureToggle
                            icon={Mail}
                            title={t("event.reminders")}
                            description={t("event.remindersDescription")}
                        >
                            <input
                                type="checkbox"
                                {...register("enable_reminders")}
                                className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                            />
                        </FeatureToggle>
                    </div>
                </SettingsSection>

                {/* =====================================
                    THEME
                ===================================== */}
                <SettingsSection icon={Palette} title={t("theme")} modal={modal}>
                    <ColorPicker
                        value={themeHue}
                        onChange={(hue) => {
                            setValue("theme_hue", hue, {
                                shouldDirty: true,
                            });
                        }}
                    />

                    {/* Preview */}
                    <div
                        className="mt-5 overflow-hidden rounded-[1.5rem] border border-border/70 bg-background p-5"
                        style={previewTheme as CSSProperties}
                    >
                        <p className="mb-4 text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                            {t("preview")}
                        </p>

                        <div className="flex items-center justify-between gap-5">
                            <div className="min-w-0">
                                <p className="truncate font-serif text-2xl font-light text-foreground">
                                    {brideName || tw("bride")} & {groomName || tw("groom")}
                                </p>

                                <p className="mt-1 text-[10px] text-muted-foreground">
                                    {t("themePreviewDescription")}
                                </p>
                            </div>

                            <div
                                className="h-10 w-10 shrink-0 rounded-full border border-black/5 shadow-sm"
                                style={{
                                    backgroundColor: `hsl(${previewTheme["--primary"]})`,
                                }}
                            />
                        </div>
                    </div>
                </SettingsSection>

                {/* =====================================
                    PLAN
                ===================================== */}
                <SettingsSection
                    icon={CreditCard}
                    title={tw("plan.sectionTitle")}
                    modal={modal}
                >
                    <p className="mb-3 text-xs leading-5 text-muted-foreground">
                        {tw("plan.sectionDescription")}
                    </p>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {PLAN_IDS.map((planId: PlanId) => (
                            <label
                                key={planId}
                                className={cn(
                                    "cursor-pointer rounded-2xl border p-3 text-center transition-colors",
                                    selectedPlan === planId
                                        ? "border-[hsl(var(--primary))] bg-[hsl(var(--accent))]"
                                        : "border-border/60 bg-background hover:bg-secondary/30",
                                )}
                            >
                                <input
                                    type="radio"
                                    value={planId}
                                    className="sr-only"
                                    {...register("plan")}
                                />

                                <span className="text-xs font-medium text-foreground">
                  {tw(`plan.${planId}`)}
                </span>
                            </label>
                        ))}
                    </div>

                    {photosEndOn && (
                        <p aria-live="polite" className="mt-3 text-xs leading-5 text-muted-foreground">
                            {tw("plan.photosUntil", { date: formatDay(locale, photosEndOn) })}
                        </p>
                    )}
                </SettingsSection>

                {/* =====================================
                    ADD-ONS
                ===================================== */}
                <SettingsSection
                    icon={Package}
                    title={tw("addons.sectionTitle")}
                    modal={modal}
                >
                    <p className="mb-3 text-xs leading-5 text-muted-foreground">
                        {tw("addons.sectionDescription")}
                    </p>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {ADDON_IDS.map((addonId: AddonId) => (
                            <label
                                key={addonId}
                                className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background p-3 transition-colors hover:bg-secondary/30"
                            >
                <span className="text-xs font-medium text-foreground">
                  {tw(`addons.${addonId}`)}
                </span>

                                <input
                                    type="checkbox"
                                    checked={selectedAddons.includes(addonId)}
                                    onChange={() => toggleAddon(addonId)}
                                    className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                                />
                            </label>
                        ))}
                    </div>
                </SettingsSection>

                {/* =====================================
                    FEATURES
                ===================================== */}
                <SettingsSection icon={MapPin} title={t("features")} modal={modal}>
                    <div className="space-y-2">
                        <FeatureToggle
                            icon={MapPin}
                            title={t("findSeat")}
                            description={t("findSeatDescription")}
                        >
                            <input
                                type="checkbox"
                                {...register("enable_find_seat")}
                                className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                            />
                        </FeatureToggle>

                        <FeatureToggle
                            icon={ImageUp}
                            title={t("photoUpload")}
                            description={t("photoUploadDescription")}
                        >
                            <input
                                type="checkbox"
                                {...register("enable_photo_upload")}
                                className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                            />
                        </FeatureToggle>

                        <FeatureToggle
                            icon={ShieldCheck}
                            title={t("autoApproveUploads")}
                            description={t("autoApproveUploadsDescription")}
                        >
                            <input
                                type="checkbox"
                                {...register("auto_approve_uploads")}
                                className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                            />
                        </FeatureToggle>
                    </div>

                    {errors.enable_find_seat?.message && (
                        <p className="mt-2 text-xs text-destructive">
                            {translateValidation(errors.enable_find_seat.message, tv)}
                        </p>
                    )}
                </SettingsSection>

                {/* =====================================
                    RSVP API KEY
                    Quick edit is a subset of the full
                    settings page -- it doesn't manage the
                    RSVP API key (that needs its own async
                    loading/create/revoke state, and doesn't
                    fit a quick modal). Link out to where it
                    actually lives instead of hiding it.
                    Only shown in modal mode: the full
                    settings page already renders the real
                    RsvpApiKeyManager directly below this
                    form, so this link would be redundant
                    there.
                ===================================== */}
                {modal && (
                    <Link
                        href={`/admin/weddings/${wedding.id}/settings`}
                        className="group flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background p-4 transition-colors hover:bg-secondary/30"
                    >
                        <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary">
                                <KeyRound
                                    className="h-3.5 w-3.5 text-muted-foreground"
                                    strokeWidth={1.6}
                                />
                            </div>

                            <div>
                                <p className="text-sm font-medium text-foreground">
                                    {t("rsvpApiKeyLink")}
                                </p>

                                <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                                    {t("rsvpApiKeyLinkDescription")}
                                </p>
                            </div>
                        </div>

                        <ArrowRight
                            className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                            strokeWidth={1.6}
                        />
                    </Link>
                )}

                {/* =====================================
                    NEW CREDENTIALS
                ===================================== */}
                {newCredentials && newCredentials.length > 0 && (
                    <section className="rounded-[1.5rem] border border-[hsl(var(--primary))]/15 bg-[hsl(var(--accent))]/45 p-5">
                        <div className="mb-5">
                            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-background">
                                <Check className="h-4 w-4 text-[hsl(var(--primary))]" />
                            </div>

                            <h2 className="text-sm font-medium text-foreground">
                                {t("newCredentials")}
                            </h2>

                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                {t("newCredentialsDescription")}
                            </p>
                        </div>

                        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card">
                            <div className="divide-y divide-border/60">
                                {newCredentials.map((credential, index) => (
                                    <div key={credential.email} className="p-4">
                                        <div className="mb-3">
                                            <p className="text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                                                {credential.role === "groom"
                                                    ? tw("groom")
                                                    : tw("bride")}
                                            </p>

                                            <p className="mt-1 text-sm font-medium text-foreground">
                                                {credential.email}
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <code className="min-w-0 flex-1 truncate rounded-xl bg-secondary px-3 py-2.5 font-mono text-xs">
                                                {credential.password}
                                            </code>

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void handleCopy(credential.password, index)
                                                }
                                                aria-label={t("copyPassword")}
                                                className={cn(
                                                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/70 transition-colors",
                                                    copiedIndex === index
                                                        ? "bg-foreground text-background"
                                                        : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                                                )}
                                            >
                                                {copiedIndex === index ? (
                                                    <Check className="h-4 w-4" />
                                                ) : (
                                                    <Copy className="h-4 w-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </section>
                )}

                {/* =====================================
                    FAILED ACCOUNTS
                ===================================== */}
                {failedEmails && failedEmails.length > 0 && (
                    <div
                        role="alert"
                        className="rounded-2xl border border-destructive/15 bg-destructive/[0.06] px-4 py-3.5"
                    >
                        <p className="text-xs leading-5 text-destructive">
                            {t("failedAccounts", {
                                emails: failedEmails.join(", "),
                            })}
                        </p>
                    </div>
                )}

                {/* =====================================
                    SERVER ERROR
                ===================================== */}
                {serverError && (
                    <div
                        role="alert"
                        className="rounded-2xl border border-destructive/15 bg-destructive/[0.06] px-4 py-3.5"
                    >
                        <p className="text-xs leading-5 text-destructive">{serverError}</p>
                    </div>
                )}

                {/* =====================================
                    SAVE
                ===================================== */}
                <div className={cn("z-20 pt-2", !modal && "sticky bottom-4")}>
                    <div
                        className={cn(
                            modal
                                ? ""
                                : "rounded-[1.5rem] border border-border/70 bg-card/90 p-2 shadow-lg backdrop-blur-xl",
                        )}
                    >
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className={cn(
                                "btn-primary w-full justify-center py-3.5 disabled:cursor-not-allowed disabled:opacity-60",
                                saved && "bg-foreground text-background",
                            )}
                        >
                            {isSubmitting ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin" />

                                    {t("saving")}
                                </>
                            ) : saved ? (
                                <>
                                    <Check className="h-4 w-4" />

                                    {t("saved")}
                                </>
                            ) : (
                                <>
                                    <Save className="h-4 w-4" />

                                    {t("saveChanges")}
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </form>
        </>
    );
}

/*
 * ============================================
 * SETTINGS SECTION
 * ============================================
 */
function SettingsSection({
                             icon: Icon,
                             title,
                             children,
                             modal,
                         }: {
    icon: typeof Users;
    title: string;
    children: ReactNode;
    modal?: boolean;
}) {
    return (
        <section
            className={cn(
                "border border-border/70 bg-card/80 shadow-sm",
                modal ? "rounded-[1.5rem] p-5" : "rounded-[2rem] p-5 sm:p-6",
            )}
        >
            <div className="mb-5 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[hsl(var(--accent))]">
                    <Icon
                        className="h-4 w-4 text-[hsl(var(--primary))]"
                        strokeWidth={1.6}
                    />
                </div>

                <h2 className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                    {title}
                </h2>
            </div>

            {children}
        </section>
    );
}

/*
 * ============================================
 * FORM FIELD
 * ============================================
 */
function FormField({
                       label,
                       children,
                       error,
                       optional,
                       optionalLabel,
                   }: {
    label: string;
    children: ReactNode;
    error?: string;
    optional?: boolean;
    optionalLabel?: string;
}) {
    return (
        <div>
            <label className="label-wedding">
                {label}

                {optional && (
                    <span className="ml-1 normal-case tracking-normal text-muted-foreground/60">
            {optionalLabel ?? "optional"}
          </span>
                )}
            </label>

            {children}

            {error && (
                <p className="mt-1.5 text-xs leading-5 text-destructive">{error}</p>
            )}
        </div>
    );
}

/*
 * ============================================
 * FEATURE TOGGLE
 * ============================================
 */
function FeatureToggle({
                           icon: Icon,
                           title,
                           description,
                           children,
                       }: {
    icon: typeof MapPin;
    title: string;
    description: string;
    children: ReactNode;
}) {
    return (
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-border/60 bg-background p-4 transition-colors hover:bg-secondary/30">
            <div className="flex min-w-0 items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary">
                    <Icon
                        className="h-3.5 w-3.5 text-muted-foreground"
                        strokeWidth={1.6}
                    />
                </div>

                <div>
                    <p className="text-sm font-medium text-foreground">{title}</p>

                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {description}
                    </p>
                </div>
            </div>

            {children}
        </label>
    );
}

function translateValidation(
    message: string | undefined,
    translate: (key: string) => string,
) {
    if (!message) {
        return undefined;
    }

    return translate(message.replace("validation.", ""));
}
