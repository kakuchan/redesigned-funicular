/**
 * 試験版（知り合いに試してもらう環境）かどうか。
 * NEXT_PUBLIC_SITE_STAGE=test のとき試験版として、画面に帯を出し、検索に載せず、メールの件名に印を付ける。
 * NEXT_PUBLIC_ の値はビルド時に埋め込まれるので、process.env.NAME の形で参照する。
 */
export function isTestStage(
  stage: string | undefined = process.env.NEXT_PUBLIC_SITE_STAGE,
): boolean {
  return stage === "test";
}

/** 試験版のメールの件名の先頭に付ける印 */
export const TEST_SUBJECT_PREFIX = "【試験版】";
