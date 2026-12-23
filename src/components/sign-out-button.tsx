"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const { error: signOutError } = await getSupabaseBrowserClient().auth.signOut();
      if (signOutError) throw signOutError;
      router.replace("/login");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось выйти из аккаунта.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => void signOut()}>
        {busy ? "Выходим…" : "Выйти из аккаунта"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
