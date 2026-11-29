"use server";

import { redirect } from "next/navigation";
import { deleteAccountById } from "@/lib/account/delete";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type DeleteAccountState = { error?: string };

/**
 * 退会: ログイン中の本人のアカウントを消す。
 * 持ち物・やり取りは DB の on delete cascade で一緒に消え、写真も消して、タグは未登録に戻す。
 * 調べるのに失敗したときなどは何も消さずに止め、やさしい文言を返す（D-013）。
 */
export async function deleteAccount(): Promise<DeleteAccountState> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) redirect("/login");

  try {
    const result = await deleteAccountById(createAdminClient(), user.id);
    if (!result.photosRemoved || !result.tagsReset) {
      // ID やメールアドレスは出さない
      console.error("account cleanup failed", {
        photosRemoved: result.photosRemoved,
        tagsReset: result.tagsReset,
      });
    }
  } catch {
    console.error("account delete failed");
    return { error: "いま退会できませんでした。少し時間をおいて、もう一度お試しください。" };
  }

  await supabase.auth.signOut();
  redirect("/");
}
