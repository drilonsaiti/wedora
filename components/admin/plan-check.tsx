"use client";

import { Loader2, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { confirmWeddingPlan } from "@/actions/wedding";
import { Link } from "@/lib/navigation";
import { PLAN_IDS, type PlanId } from "@/lib/plans";

export type PlanQuestion = {
    id: string;
    name: string;
    date: string | null;
    /** "photos, a seating plan and 210 guests" */
    uses: string;
    plan: PlanId;
    suggested: PlanId;
    /** The night the album would be deleted with each plan; null without photos. */
    photosUntil: Record<PlanId, string> | null;
};

const FIRST = 5;

/** Weddings that use more than their plan includes, with the plan to choose for each. */
export function PlanCheck({ questions }: { questions: PlanQuestion[] }) {
    const t = useTranslations("weddings.planCheck");
    const [all, setAll] = useState(false);
    if (!questions.length) return null;

    return (
        <section aria-labelledby="plan-check" className="mb-8 rounded-[1.5rem] border border-[hsl(var(--gold))]/60 bg-card p-5 shadow-sm sm:p-6">
            <h2 id="plan-check" className="flex items-start gap-3 font-serif text-2xl font-light leading-snug text-foreground">
                <TriangleAlert aria-hidden className="mt-1.5 h-5 w-5 shrink-0 text-[hsl(var(--gold))]" strokeWidth={1.6} />
                {t("title", { count: questions.length })}
            </h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{t("description")}</p>

            <ul className="mt-4 divide-y divide-border/60">
                {(all ? questions : questions.slice(0, FIRST)).map((question) => (
                    <PlanRow key={question.id} question={question} />
                ))}
            </ul>

            {!all && questions.length > FIRST && (
                <button type="button" onClick={() => setAll(true)} className="btn-secondary mt-4 min-h-11 px-5">
                    {t("showAll", { count: questions.length })}
                </button>
            )}
        </section>
    );
}

function PlanRow({ question }: { question: PlanQuestion }) {
    const t = useTranslations("weddings.planCheck");
    const tp = useTranslations("weddings.plan");
    const [plan, setPlan] = useState(question.suggested);
    const [saving, startSaving] = useTransition();

    const save = () => startSaving(async () => {
        const saved = await confirmWeddingPlan(question.id, plan).then(({ success }) => success, () => false);
        if (saved) toast.success(t("saved", { name: question.name, plan: tp(plan) }));
        else toast.error(t("failed"));
    });

    return (
        <li className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
            <div className="min-w-0">
                <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                    <Link href={`/admin/weddings/${question.id}/settings`} className="underline-offset-4 hover:underline">
                        {question.name}
                    </Link>
                    {question.date && <span className="font-normal text-muted-foreground">, {question.date}</span>}
                </p>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    {t("reason", { plan: tp(question.plan), uses: question.uses })}
                </p>
                {question.photosUntil && (
                    <p aria-live="polite" className="text-sm leading-6 text-muted-foreground">
                        {tp("photosUntil", { date: question.photosUntil[plan] })}
                    </p>
                )}
            </div>

            <div className="flex shrink-0 gap-2">
                <select
                    value={plan}
                    onChange={(event) => setPlan(event.target.value as PlanId)}
                    disabled={saving}
                    aria-label={t("choose", { name: question.name })}
                    className="input-wedding h-11 min-w-0 flex-1 py-0 text-base sm:text-sm lg:w-44"
                >
                    {PLAN_IDS.map((id) => <option key={id} value={id}>{tp(id)}</option>)}
                </select>
                <button type="button" onClick={save} disabled={saving} className="btn-primary min-h-11 shrink-0 px-5 disabled:opacity-60">
                    {saving && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
                    {t("save")}
                </button>
            </div>
        </li>
    );
}
