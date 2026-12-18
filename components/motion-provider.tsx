"use client";

import type { ReactNode } from "react";
import { domAnimation, LazyMotion } from "framer-motion";

/*
 * Components use the lightweight `m` element; this provider loads only the
 * DOM animation features they need (no layout or drag), which keeps most of
 * framer-motion out of every page's bundle.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
    return <LazyMotion features={domAnimation}>{children}</LazyMotion>;
}
