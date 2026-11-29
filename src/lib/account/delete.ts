/**
 * 退会の処理（本人の退会 /account と、運営の代行 scripts/delete-account.ts で共通）。
 * - スクリプトからも使うので "server-only" は付けず、service_role のクライアントを引数で受け取る。
 * - 持ち物・やり取りは DB の on delete cascade でユーザーと一緒に消える。
 *   写真はストレージにあるので先に消し、タグはユーザーを消したあとで未登録に戻す。
 * - 写真はメッセージの photo_path ではなく、会話ごとのフォルダ（`<会話ID>/`）の中身で消す。
 *   メッセージに付ける前に保存された写真（付けるのに失敗したもの）も取りこぼさないため。
 * - 調べるのに失敗したら、何も消さずに止める（D-013）。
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
  conversationIds: string[];
  photoPaths: string[];
};

export type AccountDeletionResult = {
  /** 写真の削除に失敗したものがあれば false（ユーザーの削除は続ける） */
  photosRemoved: boolean;
  /** タグを未登録に戻せなければ false */
  tagsReset: boolean;
};

/** DB・ストレージの一覧を1回で取る件数（Supabase の既定の上限に合わせる） */
export const PAGE_SIZE = 1000;
const REMOVE_BATCH_SIZE = 100;
const MAX_PAGES = 1000;

type Page<T> = { data: T[] | null; error: unknown };

/** 1000 件ずつ取り切る。失敗したら例外にする。 */
async function fetchAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<Page<T>>,
  errorMessage: string,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE;
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(errorMessage);
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) return rows;
  }
  throw new Error(errorMessage);
}

/** 会話のフォルダにある写真の場所（`<会話ID>/<ファイル名>`） */
async function listConversationPhotos(
  admin: AdminClient,
  conversationId: string,
): Promise<string[]> {
  const files = await fetchAll(
    (from) =>
      admin.storage.from(PHOTO_BUCKET).list(conversationId, {
        limit: PAGE_SIZE,
        offset: from,
        sortBy: { column: "name", order: "asc" },
      }),
    "写真を調べられませんでした",
  );
  return files.filter((f) => !!f.name).map((f) => `${conversationId}/${f.name}`);
}

/** 消す前に、持ち物のタグ・会話・写真の場所を集める。調べられなければ何も消さずに止める。 */
export async function planAccountDeletion(
  admin: AdminClient,
  userId: string,
): Promise<AccountDeletionPlan> {
  const items = await fetchAll(
    (from, to) =>
      admin
        .from("items")
        .select("tag_id")
        .eq("owner_id", userId)
        .order("id")
        .range(from, to),
    "持ち物を調べられませんでした",
  );

  const conversations = await fetchAll(
    (from, to) =>
      admin
        .from("conversations")
        .select("id, items!inner(owner_id)")
        .eq("items.owner_id", userId)
        .order("id")
        .range(from, to),
    "やり取りを調べられませんでした",
  );
  const conversationIds = conversations.map((c) => c.id);

  const photoPaths: string[] = [];
  for (const id of conversationIds) {
    photoPaths.push(...(await listConversationPhotos(admin, id)));
  }

  return {
    userId,
    tagIds: items.map((i) => i.tag_id),
    conversationIds,
    photoPaths,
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
  for (let i = 0; i < plan.tagIds.length; i += REMOVE_BATCH_SIZE) {
    const { error: tagsError } = await admin
      .from("tags")
      .update({ status: "unregistered" })
      .in("id", plan.tagIds.slice(i, i + REMOVE_BATCH_SIZE))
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

/** メールアドレスでユーザーを探す（大文字・小文字は区別しない）。見つからなければ null。 */
export async function findUserIdByEmail(
  admin: AdminClient,
  email: string,
): Promise<string | null> {
  const wanted = email.trim().toLowerCase();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw new Error("ユーザーを調べられませんでした");
    const users = data.users;
    const found = users.find((u) => u.email?.toLowerCase() === wanted);
    if (found) return found.id;
    if (users.length < PAGE_SIZE) return null;
  }
  throw new Error("ユーザーが多すぎて探しきれませんでした");
}
