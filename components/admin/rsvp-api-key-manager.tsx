"use client";

import {useEffect, useState} from "react";
import {formatDay} from "@/lib/dates";
import {Copy, KeyRound, Loader2, Trash2} from "lucide-react";
import {toast} from "sonner";
import {useLocale, useTranslations} from "next-intl";

import {Button} from "@/components/ui/button";
import {ConfirmationModal} from "@/components/ui/confirmation-modal";
import {createRsvpApiKeyAction, listRsvpApiKeysAction, revokeRsvpApiKeyAction,} from "@/actions/rsvp";

interface RsvpApiKeyRow {
    id: string;
    keyPrefix: string;
    label: string | null;
    createdAt: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
}

interface RsvpApiKeyManagerProps {
    weddingId: string;
    weddingSlug: string | null;
}

export function RsvpApiKeyManager({
                                      weddingId,
                                      weddingSlug,
                                  }: RsvpApiKeyManagerProps) {
    const t = useTranslations("rsvpApiKeyManager");
    const common = useTranslations("common");
    const locale = useLocale();
    const [keys, setKeys] = useState<RsvpApiKeyRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [label, setLabel] = useState("");
    const [revokingId, setRevokingId] = useState<string | null>(null);
    const [newKey, setNewKey] = useState<string | null>(null);
    const [keyToRevoke, setKeyToRevoke] = useState<RsvpApiKeyRow | null>(null);

    useEffect(() => {
        let cancelled = false;

        async function loadInitialKeys() {
            try {
                const result = await listRsvpApiKeysAction(weddingId);

                if (cancelled) {
                    return;
                }

                if (result.error) {
                    toast.error(common("error"));
                }

                setKeys(result.keys);
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void loadInitialKeys();

        return () => {
            cancelled = true;
        };
    }, [weddingId, common]);

    const refreshKeys = async () => {
        const result = await listRsvpApiKeysAction(weddingId);

        if (result.error) {
            toast.error(common("error"));
        }

        setKeys(result.keys);
    };

    const handleCreate = async () => {
        setCreating(true);

        try {
            const result = await createRsvpApiKeyAction(
                weddingId,
                label.trim() || undefined,
            );

            if (!result.success || !result.apiKey) {
                toast.error(t("createKeyFailed"));
                return;
            }

            setNewKey(result.apiKey);
            setLabel("");

            await refreshKeys();

            toast.success(t("keyCreated"));
        } finally {
            setCreating(false);
        }
    };

    const handleRevoke = async (id: string) => {
        setRevokingId(id);

        try {
            const result = await revokeRsvpApiKeyAction(weddingId, id);

            if (!result.success) {
                toast.error(t("revokeFailed"));
                return;
            }

            setKeys((current) =>
                current.map((key) =>
                    key.id === id ? {...key, revokedAt: new Date().toISOString()} : key,
                ),
            );

            toast.success(t("keyRevoked"));
        } finally {
            setRevokingId(null);
        }
    };

    const copyToClipboard = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            toast.success(t("copySuccess"));
        } catch {
            toast.error(t("copyFailed"));
        }
    };

    const activeKeys = keys.filter((key) => !key.revokedAt);

    return (
        <section className="rounded-[1.5rem] border border-border/70 bg-card/85 p-5 shadow-sm sm:p-6">
            <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-foreground">
                    <KeyRound className="h-4 w-4" strokeWidth={1.7}/>
                </div>

                <div>
                    <h2 className="font-serif text-lg font-light text-foreground">
                        {t("title")}
                    </h2>

                    <p className="text-xs text-muted-foreground">
                        {t("description")}
                    </p>
                </div>
            </div>

            <div className="mt-4 rounded-xl bg-secondary/40 p-3.5 text-xs leading-5 text-muted-foreground">
                <p>
                    <code className="rounded bg-background/70 px-1 py-0.5">
                        POST /api/public/rsvp
                    </code>{" "}
                    {t("endpoint.keySentAs")}{" "}
                    <code className="rounded bg-background/70 px-1 py-0.5">
                        Authorization: Bearer &lt;api key&gt;
                    </code>{" "}
                    {t("endpoint.or")}{" "}
                    <code className="rounded bg-background/70 px-1 py-0.5">
                        X-Api-Key: &lt;api key&gt;
                    </code>
                    , {t("endpoint.andBody")}{" "}
                    <code className="break-all rounded bg-background/70 px-1 py-0.5" translate="no">
                        {`{"weddingSlug":"${weddingSlug ?? "your-slug"}","firstName":"…","lastName":"…","status":"confirmed"}`}
                    </code>
                    . {t("endpoint.readmeNote")}
                </p>
            </div>

            {newKey && (
                <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
                    <p className="text-xs font-medium text-foreground">
                        {t("copyNowWarning")}
                    </p>

                    <div className="mt-2 flex items-center gap-2">
                        <code className="flex-1 truncate rounded-lg bg-background/80 px-3 py-2 text-xs">
                            {newKey}
                        </code>

                        <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            onClick={() => void copyToClipboard(newKey)}
                            aria-label={t("copyKeyAriaLabel")}
                        >
                            <Copy className="h-3.5 w-3.5"/>
                        </Button>
                    </div>
                </div>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input
                    type="text"
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    placeholder={t("labelPlaceholder")}
                    aria-label={t("labelPlaceholder")}
                    autoComplete="off"
                    maxLength={60}
                    className="input-wedding h-10 flex-1 rounded-xl bg-background text-sm"
                />

                <Button
                    type="button"
                    onClick={() => void handleCreate()}
                    disabled={creating}
                >
                    {creating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin"/>
                    ) : (
                        <KeyRound className="h-3.5 w-3.5"/>
                    )}
                    {t("createKey")}
                </Button>
            </div>

            <div className="mt-5 space-y-2">
                {loading && (
                    <p className="text-xs text-muted-foreground">{t("loadingKeys")}</p>
                )}

                {!loading && activeKeys.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                        {t("noActiveKeys")}
                    </p>
                )}

                {activeKeys.map((key) => (
                    <div
                        key={key.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/60 px-3.5 py-3"
                    >
                        <div className="min-w-0">
                            <p className="truncate text-sm text-foreground">
                                {key.label || t("untitledKey")}
                            </p>

                            <p className="truncate text-[11px] text-muted-foreground">
                                {key.keyPrefix}••••••••••••{" "}
                                {"· "}
                                {key.lastUsedAt
                                    ? t("lastUsed", {date: formatDay(locale, key.lastUsedAt, {month: "short"})})
                                    : t("neverUsed")}
                            </p>
                        </div>

                        <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            disabled={revokingId === key.id}
                            onClick={() => setKeyToRevoke(key)}
                            aria-label={t("revokeKeyAriaLabel")}
                        >
                            {revokingId === key.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin"/>
                            ) : (
                                <Trash2 className="h-3.5 w-3.5 text-destructive"/>
                            )}
                        </Button>
                    </div>
                ))}
            </div>

            <ConfirmationModal
                open={keyToRevoke !== null}
                onOpenChange={(open) => {
                    if (!open) setKeyToRevoke(null);
                }}
                title={t("revokeConfirmTitle")}
                description={t("revokeConfirmDescription", {label: keyToRevoke?.label || t("untitledKey")})}
                cancelLabel={common("cancel")}
                confirmLabel={t("revokeConfirm")}
                variant="destructive"
                onConfirm={async () => {
                    if (keyToRevoke) await handleRevoke(keyToRevoke.id);
                    setKeyToRevoke(null);
                }}
            />
        </section>
    );
}
