import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { applyThingOp } from "./thingOps";
import { undoChange } from "./audit";
import { dismissItem, resolveFlag, setEditionSending } from "./ops";

// A small in-memory stand-in for the Supabase query builder: enough of it to
// run the cockpit's real hide, Undo, flag and dismiss code end to end.
type Row = Record<string, unknown>;
function fakeSb(tables: Record<string, Row[]>) {
  let seq = 0;
  const get = (r: Row, k: string) => (k.includes("->>") ? (r[k.split("->>")[0]] as Row | null)?.[k.split("->>")[1]] : r[k]);
  function q(table: string) {
    const rows = (tables[table] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: { kind: "select" | "update" | "insert" | "delete" | "upsert"; values?: Row; head?: boolean } = { kind: "select" };
    let returning = false;
    const match = () => rows.filter((r) => filters.every((f) => f(r)));
    const run = () => {
      if (op.kind === "insert") {
        const r = { id: `id-${++seq}`, created_at: new Date().toISOString(), ...op.values };
        rows.push(r);
        return { data: returning ? [structuredClone(r)] : null, error: null };
      }
      if (op.kind === "upsert") {
        const key = "pin_date" in op.values! ? "pin_date" : "key";
        const hit = rows.find((r) => r[key] === op.values![key]);
        if (hit) Object.assign(hit, op.values);
        else rows.push({ ...op.values });
        return { data: null, error: null };
      }
      const hits = match();
      if (op.kind === "update") hits.forEach((r) => Object.assign(r, op.values));
      if (op.kind === "delete") hits.forEach((r) => rows.splice(rows.indexOf(r), 1));
      // Like the real client, a read hands back copies, never the stored rows.
      return { data: op.head ? null : hits.map((r) => structuredClone(r)), error: null, count: hits.length };
    };
    const b = {
      select(_c?: string, o?: { head?: boolean }) { if (op.kind === "select") op = { kind: "select", head: o?.head }; else returning = true; return b; },
      update(v: Row) { op = { kind: "update", values: v }; return b; },
      insert(v: Row) { op = { kind: "insert", values: v }; return b; },
      upsert(v: Row) { op = { kind: "upsert", values: v }; return b; },
      delete() { op = { kind: "delete" }; return b; },
      eq(k: string, v: unknown) { filters.push((r) => get(r, k) === v); return b; },
      neq(k: string, v: unknown) { filters.push((r) => get(r, k) !== v); return b; },
      is(k: string, v: unknown) { filters.push((r) => (get(r, k) ?? null) === v); return b; },
      in(k: string, v: unknown[]) { filters.push((r) => v.includes(get(r, k))); return b; },
      maybeSingle() { const res = run(); const d = Array.isArray(res.data) ? res.data[0] ?? null : res.data; return Promise.resolve({ data: d, error: null }); },
      single() { return b.maybeSingle(); },
      then(ok: (v: unknown) => unknown) { return Promise.resolve(run()).then(ok); },
    };
    return b;
  }
  return { from: q, tables } as never as import("@supabase/supabase-js").SupabaseClient & { tables: typeof tables };
}

const T = "00000000-0000-4000-8000-0000000000aa";
const NOW = Date.parse("2026-12-04T20:00:00Z");

function world() {
  return fakeSb({
    things: [{ id: T, title: "Jazz", status: "published", hidden_at: null, happening_tier: 1, starts_at: "2026-12-06T03:00:00Z", art_variant: null }],
    audit_log: [],
    hero_pins: [],
    content_flags: [{ id: "f1", status: "new", resolved_at: null }],
    cockpit_dismissals: [],
  });
}

describe("hide and Undo (acceptance)", () => {
  it("hide takes it off the site and Undo puts it back, both in the audit log", async () => {
    const sb = world();
    const thing = (sb as never as { tables: Record<string, Row[]> }).tables.things[0];
    const res = await applyThingOp(sb, T, { op: "hide" }, NOW);
    expect(res.ok).toBe(true);
    expect(thing.status).toBe("draft");
    expect(thing.hidden_at).toBe(new Date(NOW).toISOString());
    const audit = (sb as never as { tables: Record<string, Row[]> }).tables.audit_log;
    expect(audit[0]).toMatchObject({ action: "desk_hide", actor: "founder", entity_id: T });

    const undo = await undoChange(sb, res.auditId!, Date.now());
    expect(undo.ok).toBe(true);
    expect(thing.status).toBe("published");
    expect(thing.hidden_at).toBeNull();
    expect(audit.map((a) => a.action)).toEqual(["desk_hide", "desk_undo"]);
    // A second Undo of the same change is refused.
    expect((await undoChange(sb, res.auditId!, Date.now())).ok).toBe(false);
  });

  it("only a live row can be hidden; pin and its Undo restore the day's lead", async () => {
    const sb = world();
    const t = (sb as never as { tables: Record<string, Row[]> }).tables;
    const pin = await applyThingOp(sb, T, { op: "pin" }, NOW);
    expect(pin.ok).toBe(true);
    expect(t.hero_pins).toEqual([{ pin_date: "2026-12-05", thing_id: T }]);
    expect((await undoChange(sb, pin.auditId!, Date.now())).ok).toBe(true);
    expect(t.hero_pins).toEqual([]);
    t.things[0].status = "needs_review";
    expect((await applyThingOp(sb, T, { op: "hide" }, NOW)).ok).toBe(false);
  });

  it("Undo is refused after the server's minute", async () => {
    const sb = world();
    const res = await applyThingOp(sb, T, { op: "title", title: "Jazz at SOhO" }, NOW);
    expect((await undoChange(sb, res.auditId!, Date.now() + 61_000)).ok).toBe(false);
  });
});

describe("a visitor flag resolves in one tap (acceptance)", () => {
  it("Done closes it, and Undo reopens it", async () => {
    const sb = world();
    const flag = (sb as never as { tables: Record<string, Row[]> }).tables.content_flags[0];
    const res = await resolveFlag(sb, "f1", NOW);
    expect(res.ok).toBe(true);
    expect(flag.status).toBe("resolved");
    expect((await undoChange(sb, res.auditId!, Date.now())).ok).toBe(true);
    expect(flag.status).toBe("new");
  });

  it("the stale intake item cannot be dismissed", async () => {
    expect((await dismissItem(world(), "intake_stale")).ok).toBe(false);
    expect((await dismissItem(world(), "guide_stop@s1")).ok).toBe(true);
  });
});

describe("the sending switch (Wave 7 task 5, Gate D)", () => {
  const settings = () =>
    fakeSb({ app_settings: [{ key: "edition_sending", value: { enabled: false, note: "Off until Jim approves Gate D." } }], audit_log: [] });
  const enabled = (sb: ReturnType<typeof settings>) =>
    ((sb as unknown as { tables: Record<string, Row[]> }).tables.app_settings[0].value as { enabled: boolean }).enabled;

  it("turns sending on, audits it, and Undo turns it back off", async () => {
    const sb = settings();
    const res = await setEditionSending(sb, true, NOW);
    expect(res.ok).toBe(true);
    expect(enabled(sb)).toBe(true);
    const audit = (sb as unknown as { tables: Record<string, Row[]> }).tables.audit_log;
    expect(audit[0].action).toBe("desk_sending_on");
    const undo = await undoChange(sb, res.auditId!);
    expect(undo.ok).toBe(true);
    expect(enabled(sb)).toBe(false);
  });

  it("says so and writes nothing when the switch is already where asked", async () => {
    const sb = settings();
    const res = await setEditionSending(sb, false, NOW);
    expect(res).toMatchObject({ ok: true, auditId: null });
    expect((sb as unknown as { tables: Record<string, Row[]> }).tables.audit_log).toHaveLength(0);
  });

  it("turns it off again", async () => {
    const sb = settings();
    await setEditionSending(sb, true, NOW);
    const res = await setEditionSending(sb, false, NOW);
    expect(res.ok).toBe(true);
    expect(enabled(sb)).toBe(false);
  });
});
