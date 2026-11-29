/**
 * 退会の代行スクリプト（scripts/delete-account.ts）の引数の読み取り。
 *   --email <メール>  消すユーザーのメールアドレス（必須）
 *   --yes             実際に消す（なければ件数を表示するだけ）
 */
export type DeleteAccountOptions = {
  email: string;
  yes: boolean;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

export function parseDeleteAccountArgs(argv: readonly string[]): DeleteAccountOptions {
  let email: string | undefined;
  let yes = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    // メールアドレスが入っているかもしれないので、引数そのものは出さない
    if (!arg.startsWith("--")) throw new Error("不明な引数があります（--email の後に値を書いてください）");
    const [key, inline] = arg.slice(2).split("=", 2);
    if (key === "yes") {
      if (inline !== undefined) throw new Error("--yes には値を付けません");
      yes = true;
    } else if (key === "email") {
      if (email !== undefined) throw new Error("--email は1回だけ指定してください");
      const value = inline ?? argv[++i];
      if (value === undefined) throw new Error("--email に値がありません");
      email = value.trim();
    } else {
      throw new Error(`不明なオプションです: --${key}`);
    }
  }

  if (!email || email.length > 320 || !EMAIL_PATTERN.test(email)) {
    throw new Error("--email にメールアドレスを指定してください");
  }
  return { email, yes };
}
