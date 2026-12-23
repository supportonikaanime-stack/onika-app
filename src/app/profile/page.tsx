import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  let email: string | null = null;
  let configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (configured) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.getUser();
      if (!error) email = data.user?.email ?? null;
    } catch {
      configured = false;
    }
  }

  return (
    <>
      <span className="eyebrow">Твой аккаунт</span>
      <h1>Профиль</h1>
      <section className="panel">
        {email ? (
          <>
            <h2>Добро пожаловать</h2>
            <p>{email}</p>
            <div className="profile-actions">
              <Link className="button" href="/library">Моя библиотека</Link>
              <SignOutButton />
            </div>
          </>
        ) : (
          <>
            <h2>Войди в OnikaAnime</h2>
            <p>{configured ? "Авторизуйся, чтобы синхронизировать просмотр и библиотеку." : "Для авторизации нужно настроить публичные переменные Supabase."}</p>
            <div className="profile-actions">
              <Link className="button" href="/login">Войти</Link>
              <Link className="button button-secondary" href="/register">Создать аккаунт</Link>
            </div>
          </>
        )}
      </section>
    </>
  );
}
