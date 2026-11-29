"use client";

import { useActionState, useState } from "react";
import { type DeleteAccountState, deleteAccount } from "./actions";

/** 退会のボタン。取り消せないので2回押しで確かめ、失敗したときは理由を出す。 */
export function DeleteAccountForm() {
  const [state, formAction, pending] = useActionState<DeleteAccountState, FormData>(
    deleteAccount,
    {},
  );
  const [armed, setArmed] = useState(false);

  return (
    <>
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      {!armed ? (
        <button className="button button-danger" type="button" onClick={() => setArmed(true)}>
          退会する
        </button>
      ) : (
        <form action={formAction} className="confirm">
          <button className="button button-danger" type="submit" disabled={pending}>
            {pending ? "退会しています…" : "本当に退会する"}
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => setArmed(false)}
            disabled={pending}
          >
            やめる
          </button>
        </form>
      )}
    </>
  );
}
