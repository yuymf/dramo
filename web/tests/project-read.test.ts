import assert from "node:assert/strict";
import { test } from "node:test";
import { getProject, updateProject } from "../lib/api/projects";

test("a late GET cannot restore old data after PATCH or a session change", async (t) => {
  let name = "first";
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  t.mock.method(globalThis, "fetch", async (_path: string, options: RequestInit) => {
    if (options.method === "PATCH") name = "changed";
    const snapshot = name;
    if (snapshot === "first") await gate;
    return Response.json({ name: snapshot });
  });
  const late = getProject("sample");
  await updateProject("sample", { name: "changed" });
  release();
  assert.equal((await late).name, "first");
  assert.equal((await getProject("sample")).name, "changed");
  name = "other session";
  assert.equal((await getProject("sample")).name, "other session");
});
