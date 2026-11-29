import { describe, expect, it } from "vitest";
import {
  type AdminClient,
  deleteAccountById,
  findUserIdByEmail,
  planAccountDeletion,
} from "./delete";

type Result = { data?: unknown; error?: { message: string } | null };

type FakeOptions = {
  items?: Result;
  messages?: Result;
  tagsUpdate?: Result;
  remove?: Result;
  deleteUser?: Result;
  listUsers?: (page: number, perPage: number) => Result;
};

/** 呼ばれた順に記録する偽の Supabase クライアント */
function fakeClient(options: FakeOptions = {}) {
  const calls: string[] = [];

  function builder(table: string) {
    const ops: string[] = [];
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
        ops.push(`in(${column},${values.join("|")})`);
        return chain;
      },
      not(column: string, op: string, value: unknown) {
        ops.push(`not(${column},${op},${value})`);
        return chain;
      },
      then(resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) {
        calls.push(`${table}:${ops.join(".")}`);
        const isUpdate = ops.some((o) => o.startsWith("update"));
        const result =
          table === "items"
            ? options.items
            : table === "messages"
              ? options.messages
              : isUpdate
                ? options.tagsUpdate
                : undefined;
        return Promise.resolve({ data: null, error: null, ...result }).then(resolve, reject);
      },
    };
    return chain;
  }

  const client = {
    from: (table: string) => builder(table),
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          calls.push(`storage:${bucket}:remove(${paths.join("|")})`);
          return { data: [], error: null, ...options.remove };
        },
      }),
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          calls.push(`auth:deleteUser(${id})`);
          return { data: {}, error: null, ...options.deleteUser };
        },
        listUsers: async ({ page, perPage }: { page: number; perPage: number }) => {
          calls.push(`auth:listUsers(${page})`);
          return {
            data: { users: [] },
            error: null,
            ...options.listUsers?.(page, perPage),
          };
        },
      },
    },
  };
  return { client: client as unknown as AdminClient, calls };
}

const items = { data: [{ tag_id: "tag-1" }, { tag_id: "tag-2" }] };
const messages = {
  data: [
    { photo_path: "conv-1/a.jpg" },
    { photo_path: "conv-1/b.jpg" },
    { photo_path: null },
  ],
};

describe("planAccountDeletion", () => {
  it("持ち物のタグと写真の場所を集める（本人の分だけを条件にする）", async () => {
    const { client, calls } = fakeClient({ items, messages });
    const plan = await planAccountDeletion(client, "user-1");
    expect(plan).toEqual({
      userId: "user-1",
      tagIds: ["tag-1", "tag-2"],
      photoPaths: ["conv-1/a.jpg", "conv-1/b.jpg"],
    });
    expect(calls).toEqual([
      "items:select(tag_id).eq(owner_id,user-1)",
      "messages:select(photo_path, conversations!inner(items!inner(owner_id))).eq(conversations.items.owner_id,user-1).not(photo_path,is,null)",
    ]);
  });

  it("調べられないときは何も消さずに止まる", async () => {
    const { client, calls } = fakeClient({ items, messages: { error: { message: "x" } } });
    await expect(deleteAccountById(client, "user-1")).rejects.toThrow("写真を調べられませんでした");
    expect(calls.some((c) => c.startsWith("storage") || c.startsWith("auth"))).toBe(false);
  });
});

describe("deleteAccountById", () => {
  it("写真 → ユーザー → タグの順に消す", async () => {
    const { client, calls } = fakeClient({ items, messages });
    const result = await deleteAccountById(client, "user-1");
    expect(result).toEqual({ photosRemoved: true, tagsReset: true });
    expect(calls.slice(2)).toEqual([
      "storage:photos:remove(conv-1/a.jpg|conv-1/b.jpg)",
      "auth:deleteUser(user-1)",
      'tags:update({"status":"unregistered"}).in(id,tag-1|tag-2).eq(status,active)',
    ]);
  });

  it("写真がないときはストレージを呼ばない", async () => {
    const { client, calls } = fakeClient({ items, messages: { data: [] } });
    await deleteAccountById(client, "user-1");
    expect(calls.some((c) => c.startsWith("storage"))).toBe(false);
    expect(calls).toContain("auth:deleteUser(user-1)");
  });

  it("持ち物がないときはタグを更新しない", async () => {
    const { client, calls } = fakeClient({ items: { data: [] }, messages: { data: [] } });
    await deleteAccountById(client, "user-1");
    expect(calls.some((c) => c.startsWith("tags"))).toBe(false);
  });

  it("写真を多く持つときは 100 件ずつ消す", async () => {
    const many = Array.from({ length: 250 }, (_, i) => ({ photo_path: `c/${i}.jpg` }));
    const { client, calls } = fakeClient({ items, messages: { data: many } });
    await deleteAccountById(client, "user-1");
    expect(calls.filter((c) => c.startsWith("storage"))).toHaveLength(3);
  });

  it("ユーザーを消せないときは例外にして、タグは戻さない", async () => {
    const { client, calls } = fakeClient({
      items,
      messages,
      deleteUser: { error: { message: "x" } },
    });
    await expect(deleteAccountById(client, "user-1")).rejects.toThrow("退会できませんでした");
    expect(calls.some((c) => c.startsWith("tags"))).toBe(false);
  });

  it("写真を消せなくてもユーザーは消し、結果で知らせる", async () => {
    const { client, calls } = fakeClient({ items, messages, remove: { error: { message: "x" } } });
    const result = await deleteAccountById(client, "user-1");
    expect(result).toEqual({ photosRemoved: false, tagsReset: true });
    expect(calls).toContain("auth:deleteUser(user-1)");
  });

  it("タグを戻せないときは結果で知らせる", async () => {
    const { client } = fakeClient({ items, messages, tagsUpdate: { error: { message: "x" } } });
    expect(await deleteAccountById(client, "user-1")).toEqual({
      photosRemoved: true,
      tagsReset: false,
    });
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
