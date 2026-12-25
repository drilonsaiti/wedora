import { notFound } from "next/navigation";

/*
 * Any localized path that matches no other route lands here, so it gets
 * the styled, translated not-found page. Without this, Next.js serves its
 * prerendered default 404, whose inline scripts carry no CSP nonce and
 * are blocked by the browser.
 */
export default function LocalizedCatchAllPage() {
    notFound();
}
