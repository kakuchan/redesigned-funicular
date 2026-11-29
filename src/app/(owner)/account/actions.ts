"use server";

import { redirect } from "next/navigation";
import { deleteAccountById } from "@/lib/account/delete";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * 退会: ログイン中の本人のアカウントを消す。
 * 持ち物・やり取りは DB の on delete cascade で一緒に消え、写真も消して、タグは未登録に戻す。
 */
export async function deleteAccount() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) redirect("/login");

  await deleteAccountById(createAdminClient(), user.id);
  await supabase.auth.signOut();
  redirect("/");
}
