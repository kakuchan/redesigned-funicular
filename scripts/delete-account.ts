/**
 * 問い合わせを受けて、運営が退会を代行する（本人の退会 /account と同じ処理）。
 * 写真をストレージから消し、ユーザーを消し（持ち物・やり取りは一緒に消える）、タグを未登録に戻す。
 *
 * 使い方:
 *   npm run account:delete -- --email user@example.com          件数を表示するだけ（消さない）
 *   npm run account:delete -- --email user@example.com --yes    実際に消す
 *
 * 必要な環境変数（運営の端末でだけ設定する。コミットしない）:
 *   SUPABASE_URL         Supabase の API URL（なければ NEXT_PUBLIC_SUPABASE_URL）
 *   SUPABASE_SECRET_KEY  Supabase の secret key（service_role）
 *
 * 出力にはユーザー ID と件数だけを出す（メールアドレス・持ち物の名前・やり取りの本文は出さない）。
 * 端末の履歴やログに残っても困らないようにするため。
 */
import { createClient } from "@supabase/supabase-js";
import { parseDeleteAccountArgs } from "../src/lib/account/args.ts";
import {
  executeAccountDeletion,
  findUserIdByEmail,
  planAccountDeletion,
} from "../src/lib/account/delete.ts";
import type { Database } from "../src/lib/supabase/database.types.ts";

async function main() {
  const options = parseDeleteAccountArgs(process.argv.slice(2));

  const supabaseUrl =
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !secretKey) {
    throw new Error(
      "SUPABASE_URL（または NEXT_PUBLIC_SUPABASE_URL）と SUPABASE_SECRET_KEY を設定してください",
    );
  }

  const supabase = createClient<Database>(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const userId = await findUserIdByEmail(supabase, options.email);
  if (!userId) {
    throw new Error("指定したメールアドレスのユーザーは見つかりませんでした（何も消していません）");
  }

  const plan = await planAccountDeletion(supabase, userId);
  console.log(`対象のユーザー ID: ${userId}`);
  console.log(`持ち物: ${plan.tagIds.length} 件（タグは未登録に戻します）`);
  console.log(`やり取り: ${plan.conversationIds.length} 件`);
  console.log(`写真: ${plan.photoPaths.length} 件（ストレージの会話ごとのフォルダにあるもの）`);

  if (!options.yes) {
    console.log("確認だけで止めました。消すときは --yes を付けて実行してください。");
    return;
  }

  const result = await executeAccountDeletion(supabase, plan);
  console.log("退会の処理をしました（持ち物・やり取りも消えました）");
  if (!result.photosRemoved) {
    console.error(
      "写真の一部を消せませんでした。ストレージの photos バケットを確認してください",
    );
  }
  if (!result.tagsReset) {
    console.error(
      "タグを未登録に戻せませんでした。tags テーブルで次の ID の status を確認してください",
    );
    for (const id of plan.tagIds) console.error(`  ${id}`);
  }
  if (!result.photosRemoved || !result.tagsReset) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
