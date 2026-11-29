import { describe, expect, it } from "vitest";
import {
  type AdminClient,
  deleteAccountById,
  findUserIdByEmail,
  planAccountDeletion,
} from "./delete";

type Err = { message: string } | null;

type FakeOptions = {
  items?: { tag_id: string }[];
  conversations?: { id: string }[];
  /** 会話 ID ごとのストレージのファイル名 */
  files?: Record<string, string[]>;
  itemsError?: Err;
  conversationsError?: Err;
  listError?: Err;
  tagsUpdateError?: Err;
  removeError?: Err;
  deleteUserError?: Err;
  listUsers?: (page: number, perPage: number) => { data?: unknown; error?: Err };
};

/** 呼ばれた順に記録する偽の Supabase クライアント（range・offset でページングする） */
function fakeClient(options: FakeOptions = {}) {
  const calls: string[] = [];

  function builder(table: string) {
    const ops: string[] = [];
    let range: [number, number] | null = null;
    const chain = {
      select(columns: string) {
        ops.push(`select(${columns})`);
        return chain;
      },
      update(values: unknown) {
        ops.push(`update(${JSON.stringify(values)})`);
        return chain;
      },
      eq(column: string, value: unknown) {
        ops.push(`eq(${column},${value})`);
        return chain;
      },
      in(column: string, values: unknown[]) {
        ops.push(`in(${column},${values.length})`);
        return chain;
      },
      order(column: string) {
        ops.push(`order(${column})`);
        return chain;
      },
      range(from: number, to: number) {
        ops.push(`range(${from},${to})`);
        range = [from, to];
        return chain;
      },
      then(resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) {
        calls.push(`${table}:${ops.join(".")}`);
        const page = <T,>(rows: T[] = []) => (range ? rows.slice(range[0], range[1] + 1) : rows);
        let result: { data: unknown; error: Err };
        if (table === "items") {
          result = { data: page(options.items), error: options.itemsError ?? null };
        } else if (table === "conversations") {
          result = { data: page(options.conversations), error: options.conversationsError ?? null };
        } else {
          result = { data: null, error: options.tagsUpdateError ?? null };
        }
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return chain;
  }

  const client = {
    from: (table: string) => builder(table),
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, opts: { limit: number; offset: number }) => {
          calls.push(`storage:${bucket}:list(${prefix},${opts.offset})`);
          if (options.listError) return { data: null, error: options.listError };
          const names = options.files?.[prefix] ?? [];
          return {
            data: names.slice(opts.offset, opts.offset + opts.limit).map((name) => ({ name })),
            error: null,
          };
        },
        remove: async (paths: string[]) => {
          calls.push(`storage:${bucket}:remove(${paths.length})`);
          return { data: [], error: options.removeError ?? null };
        },
      }),
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          calls.push(`auth:deleteUser(${id})`);
          return { data: {}, error: options.deleteUserError ?? null };
        },
        listUsers: async ({ page, perPage }: { page: number; perPage: number }) => {
          calls.push(`auth:listUsers(${page})`);
          return { data: { users: [] }, error: null, ...options.listUsers?.(page, perPage) };
        },
      },
    },
  };
  return { client: client as unknown as AdminClient, calls };
}

const items = [{ tag_id: "tag-1" }, { tag_id: "tag-2" }];
const conversations = [{ id: "conv-1" }, { id: "conv-2" }];
const files = { "conv-1": ["m1.jpg", "m2.jpg"], "conv-2": ["m3.jpg"] };

describe("planAccountDeletion", () => {
  it("持ち物のタグ・会話・会話のフォルダの写真を集める（本人の分だけを条件にする）", async () => {
    const { client, calls } = fakeClient({ items, conversations, files });
    const plan = await planAccountDeletion(client, "user-1");
    expect(plan).toEqual({
      userId: "user-1",
      tagIds: ["tag-1", "tag-2"],
      conversationIds: ["conv-1", "conv-2"],
      photoPaths: ["conv-1/m1.jpg", "conv-1/m2.jpg", "conv-2/m3.jpg"],
    });
    expect(calls).toEqual([
      "items:select(tag_id).eq(owner_id,user-1).order(id).range(0,999)",
      "conversations:select(id, items!inner(owner_id)).eq(items.owner_id,user-1).order(id).range(0,999)",
      "storage:photos:list(conv-1,0)",
      "storage:photos:list(conv-2,0)",
    ]);
  });

  it("メッセージに付く前の写真（photo_path が null のもの）も、フォルダにあれば数える", async () => {
    // DB のメッセージは見ず、ストレージのフォルダの中身だけで決める
    const { client } = fakeClient({ items, conversations: [{ id: "conv-1" }], files: { "conv-1": ["orphan.jpg"] } });
    expect((await planAccountDeletion(client, "user-1")).photoPaths).toEqual(["conv-1/orphan.jpg"]);
  });

  it("持ち物・会話・写真が 1000 件をこえても取り切る", async () => {
    const manyItems = Array.from({ length: 2500 }, (_, i) => ({ tag_id: `tag-${i}` }));
    const manyConvs = Array.from({ length: 1001 }, (_, i) => ({ id: `c${i}` }));
    const manyFiles = { c0: Array.from({ length: 1500 }, (_, i) => `${i}.jpg`) };
    const { client, calls } = fakeClient({
      items: manyItems,
      conversations: manyConvs,
      files: manyFiles,
    });
    const plan = await planAccountDeletion(client, "user-1");
    expect(plan.tagIds).toHaveLength(2500);
    expect(plan.conversationIds).toHaveLength(1001);
    expect(plan.photoPaths).toHaveLength(1500);
    expect(calls.filter((c) => c.startsWith("items:"))).toHaveLength(3);
    expect(calls).toContain("storage:photos:list(c0,1000)");
  });

  it.each([
    [{ itemsError: { message: "x" } }, "持ち物を調べられませんでした"],
    [{ conversationsError: { message: "x" } }, "やり取りを調べられませんでした"],
    [{ listError: { message: "x" } }, "写真を調べられませんでした"],
  ])("調べられないときは何も消さずに止まる %#", async (failure, message) => {
    const { client, calls } = fakeClient({ items, conversations, files, ...failure });
    await expect(deleteAccountById(client, "user-1")).rejects.toThrow(message);
    expect(calls.some((c) => c.includes("remove") || c.startsWith("auth") || c.startsWith("tags"))).toBe(false);
  });
});

describe("deleteAccountById", () => {
  it("写真 → ユーザー → タグの順に消す", async () => {
    const { client, calls } = fakeClient({ items, conversations, files });
    const result = await deleteAccountById(client, "user-1");
    expect(result).toEqual({ photosRemoved: true, tagsReset: true });
    expect(calls.slice(4)).toEqual([
      "storage:photos:remove(3)",
      "auth:deleteUser(user-1)",
      'tags:update({"status":"unregistered"}).in(id,2).eq(status,active)',
    ]);
  });

  it("写真がないときはストレージから消さない", async () => {
    const { client, calls } = fakeClient({ items, conversations });
    await deleteAccountById(client, "user-1");
    expect(calls.some((c) => c.includes("remove"))).toBe(false);
    expect(calls).toContain("auth:deleteUser(user-1)");
  });

  it("持ち物がないときはタグを更新しない", async () => {
    const { client, calls } = fakeClient();
    await deleteAccountById(client, "user-1");
    expect(calls.some((c) => c.startsWith("tags"))).toBe(false);
  });

  it("写真を多く持つときは 100 件ずつ消す", async () => {
    const many = { "conv-1": Array.from({ length: 250 }, (_, i) => `${i}.jpg`) };
    const { client, calls } = fakeClient({ items, conversations, files: many });
    await deleteAccountById(client, "user-1");
    expect(calls.filter((c) => c.includes("remove"))).toHaveLength(3);
  });

  it("ユーザーを消せないときは例外にして、タグは戻さない", async () => {
    const { client, calls } = fakeClient({
      items,
      conversations,
      files,
      deleteUserError: { message: "x" },
    });
    await expect(deleteAccountById(client, "user-1")).rejects.toThrow("退会できませんでした");
    expect(calls.some((c) => c.startsWith("tags"))).toBe(false);
  });

  it("写真を消せなくてもユーザーは消し、結果で知らせる", async () => {
    const { client, calls } = fakeClient({ items, conversations, files, removeError: { message: "x" } });
    expect(await deleteAccountById(client, "user-1")).toEqual({ photosRemoved: false, tagsReset: true });
    expect(calls).toContain("auth:deleteUser(user-1)");
  });

  it("タグを戻せないときは結果で知らせる", async () => {
    const { client } = fakeClient({ items, conversations, files, tagsUpdateError: { message: "x" } });
    expect(await deleteAccountById(client, "user-1")).toEqual({ photosRemoved: true, tagsReset: false });
  });
});

describe("findUserIdByEmail", () => {
  it("ページをめくって、大文字・小文字を区別せずに探す", async () => {
    const { client, calls } = fakeClient({
      listUsers: (page, perPage) => ({
        data: {
          users:
            page === 1
              ? Array.from({ length: perPage }, (_, i) => ({ id: `u${i}`, email: `x${i}@example.com` }))
              : [{ id: "target", email: "Owner@Example.com" }],
        },
      }),
    });
    expect(await findUserIdByEmail(client, "owner@example.com")).toBe("target");
    expect(calls).toEqual(["auth:listUsers(1)", "auth:listUsers(2)"]);
  });

  it("見つからないときは null", async () => {
    const { client } = fakeClient({
      listUsers: () => ({ data: { users: [{ id: "u1", email: "a@example.com" }] } }),
    });
    expect(await findUserIdByEmail(client, "b@example.com")).toBeNull();
  });

  it("調べられないときは例外にする", async () => {
    const { client } = fakeClient({
      listUsers: () => ({ data: { users: [] }, error: { message: "x" } }),
    });
    await expect(findUserIdByEmail(client, "a@example.com")).rejects.toThrow(
      "ユーザーを調べられませんでした",
    );
  });
});
