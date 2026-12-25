export interface WeddingThemeVars {
    '--primary': string
    '--primary-foreground': string
    '--accent': string
    '--accent-foreground': string
    '--gold': string
    '--ring': string
    '--blush': string
    '--dark': string
}

export type WeddingColorPresetId =
    | 'rose'
    | 'ocean'
    | 'sage'
    | 'violet'
    | 'terracotta'
    | 'burgundy'

export interface WeddingColorPreset {
    id: WeddingColorPresetId
    hue: number
}

/*
 * ============================================
 * WEDDING THEME GENERATOR
 *
 * Only the actual wedding accent changes.
 *
 * Champagne gold stays neutral so every
 * generated theme still feels like Wedora.
 * ============================================
 */
export function generateWeddingTheme(
    hue: number
): WeddingThemeVars {
    const clampedHue =
        Math.max(
            0,
            Math.min(
                360,
                hue
            )
        )

    return {
        /*
         * Main wedding color.
         *
         * Deep enough for buttons/text while
         * remaining soft and elegant.
         */
        '--primary':
            `${clampedHue} 36% 46%`,

        '--primary-foreground':
            '0 0% 100%',

        /*
         * Very light version used for icon
         * backgrounds and subtle highlights.
         */
        '--accent':
            `${clampedHue} 30% 94%`,

        '--accent-foreground':
            `${clampedHue} 34% 34%`,

        /*
         * Focus states follow the selected
         * wedding color.
         */
        '--ring':
            `${clampedHue} 36% 46%`,

        /*
         * Ambient glow derived from the wedding
         * color but intentionally very soft.
         */
        '--blush':
            `${clampedHue} 38% 88%`,

        /*
         * Champagne stays champagne.
         *
         * Do NOT rotate this with the selected hue.
         */
        '--gold':
            '38 45% 54%',

        /*
         * Keep dark surfaces neutral rather than
         * tinting the whole dark mode with the
         * wedding color.
         */
        '--dark':
            '24 18% 10%',
    }
}

/*
 * ============================================
 * DARK MODE
 *
 * The same wedding hue, tuned like the global
 * .dark palette in globals.css: a lighter main
 * color that reads on dark surfaces, and deep
 * (not near-white) accent and glow colors.
 * --dark is left to the global dark palette.
 * ============================================
 */
export function generateWeddingDarkTheme(
    hue: number
): Omit<WeddingThemeVars, '--dark'> {
    const clampedHue = Math.max(0, Math.min(360, hue))

    return {
        '--primary': `${clampedHue} 48% 66%`,
        '--primary-foreground': '24 18% 10%',
        '--accent': `${clampedHue} 28% 20%`,
        '--accent-foreground': `${clampedHue} 48% 82%`,
        '--ring': `${clampedHue} 48% 66%`,
        '--blush': `${clampedHue} 28% 28%`,
        '--gold': '38 55% 64%',
    }
}

/*
 * The <style> content a wedding page injects. The light values go on
 * :root; the dark values need the .dark class, otherwise this later :root
 * rule would override the global dark palette with light-mode colors.
 */
export function weddingThemeCss(hue: number): string {
    const declarations = (vars: object) =>
        Object.entries(vars).map(([name, value]) => `${name}: ${value};`).join(' ')

    return `:root { ${declarations(generateWeddingTheme(hue))} } `
        + `:root.dark { ${declarations(generateWeddingDarkTheme(hue))} }`
}

/*
 * ============================================
 * COLOR PRESETS
 *
 * Only stable IDs are stored here.
 * Visible names are translated in the UI.
 * ============================================
 */
export const WEDDING_COLOR_PRESETS: readonly WeddingColorPreset[] =
    [
        {
            id: 'rose',
            hue: 355,
        },
        {
            id: 'ocean',
            hue: 205,
        },
        {
            id: 'sage',
            hue: 150,
        },
        {
            id: 'violet',
            hue: 265,
        },
        {
            id: 'terracotta',
            hue: 25,
        },
        {
            id: 'burgundy',
            hue: 340,
        },
    ]