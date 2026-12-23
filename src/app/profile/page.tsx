import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function ProfilePage() {
  let email: string | null = null;
  let configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (configured) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.auth.getUser();
      email = data.user?.email ?? null;
    } catch {
      configured = false;
    }
  }
  return (
    <>
      <span className="eyebrow">Твой аккаунт</span>
      <h1>Профиль</h1>
      <section className="panel">
        {email ? <><h2>Добро пожаловать</h2><p>{email}</p></> : <><h2>Войди в OnikaAnime</h2><p>{configured ? "Авторизуйся, чтобы синхронизировать просмотр и библиотеку." : "Для авторизации нужно настроить публичные переменные Supabase."}</p><Link className="button" href="/login">Войти</Link></>}
      </section>
    </>
  );
}