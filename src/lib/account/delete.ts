/**
 * 退会の処理（本人の退会 /account と、運営の代行 scripts/delete-account.ts で共通）。
 * - スクリプトからも使うので "server-only" は付けず、service_role のクライアントを引数で受け取る。
 * - 持ち物・やり取りは DB の on delete cascade でユーザーと一緒に消える。
 *   写真はストレージにあるので先に消し、タグはユーザーを消したあとで未登録に戻す。
 * - ログやエラー文にメールアドレス・本文などの個人情報を入れない。
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_BUCKET } from "../photos/bucket.ts";
import type { Database } from "../supabase/database.types.ts";

export type AdminClient = SupabaseClient<Database>;

/** 退会で消すもの（件数の表示にも使う） */
export type AccountDeletionPlan = {
  userId: string;
  tagIds: string[];
  photoPaths: string[];
};

export type AccountDeletionResult = {
  /** 写真の削除に失敗したものがあれば false（ユーザーの削除は続ける） */
  photosRemoved: boolean;
  /** タグを未登録に戻せなければ false */
  tagsReset: boolean;
};

const REMOVE_BATCH_SIZE = 100;

/** 消す前に、持ち物のタグと写真の場所を集める。調べられなければ何も消さずに止める。 */
export async function planAccountDeletion(
  admin: AdminClient,
  userId: string,
): Promise<AccountDeletionPlan> {
  const { data: items, error: itemsError } = await admin
    .from("items")
    .select("tag_id")
    .eq("owner_id", userId);
  if (itemsError) throw new Error("持ち物を調べられませんでした");

  const { data: photos, error: photosError } = await admin
    .from("messages")
    .select("photo_path, conversations!inner(items!inner(owner_id))")
    .eq("conversations.items.owner_id", userId)
    .not("photo_path", "is", null);
  if (photosError) throw new Error("写真を調べられませんでした");

  return {
    userId,
    tagIds: (items ?? []).map((i) => i.tag_id),
    photoPaths: (photos ?? []).map((p) => p.photo_path).filter((p): p is string => !!p),
  };
}

/** 写真 → ユーザー → タグの順に消す。ユーザーを消せなければ例外にする（タグは戻さない）。 */
export async function executeAccountDeletion(
  admin: AdminClient,
  plan: AccountDeletionPlan,
): Promise<AccountDeletionResult> {
  let photosRemoved = true;
  for (let i = 0; i < plan.photoPaths.length; i += REMOVE_BATCH_SIZE) {
    const { error } = await admin.storage
      .from(PHOTO_BUCKET)
      .remove(plan.photoPaths.slice(i, i + REMOVE_BATCH_SIZE));
    if (error) photosRemoved = false;
  }

  const { error } = await admin.auth.admin.deleteUser(plan.userId);
  if (error) throw new Error("退会できませんでした");

  let tagsReset = true;
  if (plan.tagIds.length > 0) {
    const { error: tagsError } = await admin
      .from("tags")
      .update({ status: "unregistered" })
      .in("id", plan.tagIds)
      .eq("status", "active");
    if (tagsError) tagsReset = false;
  }
  return { photosRemoved, tagsReset };
}

/** 調べてから消す（本人の退会用）。 */
export async function deleteAccountById(
  admin: AdminClient,
  userId: string,
): Promise<AccountDeletionResult> {
  const plan = await planAccountDeletion(admin, userId);
  return executeAccountDeletion(admin, plan);
}

const LIST_PER_PAGE = 1000;
const MAX_PAGES = 1000;

/** メールアドレスでユーザーを探す（大文字・小文字は区別しない）。見つからなければ null。 */
export async function findUserIdByEmail(
  admin: AdminClient,
  email: string,
): Promise<string | null> {
  const wanted = email.trim().toLowerCase();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: LIST_PER_PAGE });
    if (error) throw new Error("ユーザーを調べられませんでした");
    const users = data.users;
    const found = users.find((u) => u.email?.toLowerCase() === wanted);
    if (found) return found.id;
    if (users.length < LIST_PER_PAGE) return null;
  }
  throw new Error("ユーザーが多すぎて探しきれませんでした");
}
