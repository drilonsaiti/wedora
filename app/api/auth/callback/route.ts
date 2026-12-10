import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const destinations = new Set(["/admin/reset-password", "/couple/reset-password", "/admin/dashboard"]);

export async function GET(request: Request) {
    const { searchParams, origin } = new URL(request.url);
    const code = searchParams.get("code");
    const next = searchParams.get("next") ?? "/admin/dashboard";
    const destination = destinations.has(next) ? next : "/admin/dashboard";

    if (code && code.length <= 256) {
        const supabase = await createClient();
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (!error) return NextResponse.redirect(new URL(destination, origin));
    }

    const login = new URL(destination === "/couple/reset-password" ? "/couple/login" : "/admin/login", origin);
    login.searchParams.set("error", "auth_callback_failed");
    return NextResponse.redirect(login);
}
