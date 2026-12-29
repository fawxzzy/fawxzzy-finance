// @vitest-environment node
// The one-time offer to move this device's data into the signed-in account: what is offered, that the move is
// idempotent and resumable, that the device copy is kept, and that two accounts on one device never see each
// other's rows. The account side is the real Supabase repository over the shared fake PostgREST. Fake ids only.
import { describe, expect, it } from 'vitest';
import { fakePostgrest, type Call } from '../data/fake-postgrest';
import { createMemoryRepository } from '../data/memory-repository';
import { cloneData, emptyFinanceData } from '../data/mutations';
import { createSupabaseRepository } from '../data/supabase-repository';
import { makeSampleData, type FinanceData } from '../domain';
import { MOVE_SETTINGS_TOO_BIG, createImportController, describeCounts, importKey, readMark, countsOf, totalOf, type ImportController } from './local-import';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** Device data like a phone that was used before signing in: every set-aside has a target account. */
function deviceData(): FinanceData {
  const data = makeSampleData('2027-01-18', 'busy');
  return { ...data, setAsides: data.setAsides.filter((s) => s.toAccountId) };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), map };
}

function setup(options: { data?: FinanceData; failOn?: (call: Call) => boolean } = {}) {
  const server = fakePostgrest(options.failOn ? { failOn: options.failOn } : {});
  const local = createMemoryRepository(options.data ?? deviceData());
  const storage = memoryStorage();
  const forUser = (userId: string, onMoved?: () => void): { controller: ImportController; remote: ReturnType<typeof createSupabaseRepository> } => {
    const remote = createSupabaseRepository({ db: server.db, userId });
    return { controller: createImportController({ local, remote, storage, userId, ...(onMoved ? { onMoved } : {}) }), remote };
  };
  return { server, local, storage, forUser };
}

describe('the import offer', () => {
  it('offers a device that holds data, with both counts, and changes nothing until asked', async () => {
    const { server, forUser } = setup();
    const { controller } = forUser(USER_A);
    await controller.inspect();
    const state = controller.getState();
    expect(state.phase).toBe('offer');
    if (state.phase !== 'offer') return;
    expect(totalOf(state.device)).toBeGreaterThan(0);
    expect(totalOf(state.account)).toBe(0);
    expect(server.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('offers nothing for an empty device, and nothing again once the account answered', async () => {
    const empty = setup({ data: emptyFinanceData() });
    const first = empty.forUser(USER_A).controller;
    await first.inspect();
    expect(first.getState().phase).toBe('none');

    const used = setup();
    const { controller } = used.forUser(USER_A);
    await controller.inspect();
    controller.startFresh();
    expect(readMark(used.storage, USER_A)).toBe('fresh');
    const again = used.forUser(USER_A).controller;
    await again.inspect();
    expect(again.getState().phase).toBe('none');
  });

  it('shows what the account already holds before anything is moved in', async () => {
    const { forUser } = setup();
    const a = forUser(USER_A);
    await a.controller.inspect();
    await a.controller.move();
    // The same account on a second phone: the offer carries the account's own counts.
    const secondPhone = setup({ data: deviceData() });
    await createSupabaseRepository({ db: secondPhone.server.db, userId: USER_A }).importData(deviceData(), { settings: false });
    const again = secondPhone.forUser(USER_A).controller;
    await again.inspect();
    const state = again.getState();
    expect(state.phase === 'offer' && totalOf(state.account)).toBeGreaterThan(0);
  });
});

describe('moving the data', () => {
  it('writes every item, reads it back, marks it imported and keeps the device copy', async () => {
    let moved = 0;
    const { local, storage, forUser } = setup();
    const { controller, remote } = forUser(USER_A, () => (moved += 1));
    const before = countsOf(await local.load());
    await controller.inspect();
    await controller.move();
    expect(controller.getState()).toMatchObject({ phase: 'moved', kept: 0 });
    expect(moved).toBe(1);
    expect(readMark(storage, USER_A)).toBe('imported');
    expect(countsOf(await local.load())).toEqual(before); // never deleted
    expect(countsOf(await remote.load())).toEqual(before);
  });

  it('is idempotent: moving again changes no row count', async () => {
    const { server, forUser } = setup();
    const { controller, remote } = forUser(USER_A);
    await controller.inspect();
    await controller.move();
    const once = countsOf(await remote.load());
    const rows = server.tables.get('bills')?.length;
    // A second visit before the mark was read (another tab): the same move again.
    const twin = forUser(USER_A);
    await twin.controller.inspect();
    await twin.remote.importData(await createMemoryRepository(deviceData()).load(), { settings: false });
    expect(countsOf(await twin.remote.load())).toEqual(once);
    expect(server.tables.get('bills')?.length).toBe(rows);
  });

  it('keeps the offer, with a reason, when a write fails, and finishes on the next try', async () => {
    let failing = true;
    const { storage, forUser } = setup({ failOn: (call) => failing && call.method === 'POST' && call.table === 'bills' });
    const { controller, remote } = forUser(USER_A);
    await controller.inspect();
    await controller.move();
    const state = controller.getState();
    expect(state.phase === 'offer' && state.problem).toMatch(/Nothing was lost/);
    expect(readMark(storage, USER_A)).toBeNull();
    failing = false;
    await controller.move();
    expect(controller.getState().phase).toBe('moved');
    expect(readMark(storage, USER_A)).toBe('imported');
    expect(totalOf(countsOf(await remote.load()))).toBeGreaterThan(0);
  });

  it('oversized settings get their own message, not the connection one', async () => {
    const data = deviceData();
    const huge = { ...data, settings: { ...data.settings, categories: Array.from({ length: 800 }, (_v, i) => `Category number ${i}`) } };
    const { storage, forUser } = setup({ data: huge });
    const { controller } = forUser(USER_A);
    await controller.inspect();
    await controller.move();
    const state = controller.getState();
    expect(state.phase === 'offer' && state.problem).toBe(MOVE_SETTINGS_TOO_BIG);
    expect(MOVE_SETTINGS_TOO_BIG).not.toMatch(/online|connection/i);
    expect(readMark(storage, USER_A)).toBeNull();
  });

  it('does not mark it moved when the account does not hold everything afterwards', async () => {
    const { local, storage, forUser } = setup();
    const { remote } = forUser(USER_A);
    // A server that reports every write as done but whose read-back is missing the paychecks.
    let loads = 0;
    const forgetful = {
      ...remote,
      load: async () => {
        loads += 1;
        const data = await remote.load();
        return loads > 2 ? { ...data, paychecks: [] } : data;
      },
    };
    const controller = createImportController({ local, remote: forgetful, storage, userId: USER_A });
    await controller.inspect();
    await controller.move();
    expect(readMark(storage, USER_A)).toBeNull();
    expect(controller.getState().phase).toBe('offer');
  });

  it('counts set-asides the database cannot hold as kept on the device, and still marks the rest moved', async () => {
    const data = makeSampleData('2027-01-18', 'busy');
    const loose = { ...data.setAsides[0]!, id: 'sa-loose', toAccountId: '' };
    const { local, forUser } = setup({ data: { ...data, setAsides: [...data.setAsides.filter((s) => s.toAccountId), loose] } });
    const { controller } = forUser(USER_A);
    await controller.inspect();
    await controller.move();
    expect(controller.getState()).toMatchObject({ phase: 'moved', kept: 1 });
    expect((await local.load()).setAsides.some((s) => s.id === 'sa-loose')).toBe(true);
  });

  it('leaves the account its own settings', async () => {
    const data = { ...deviceData(), settings: { ...deviceData().settings, savingsTargetCents: 12345 } };
    const { server, forUser } = setup({ data });
    const accountA = createSupabaseRepository({ db: server.db, userId: USER_A });
    await accountA.saveSettings({ ...data.settings, savingsTargetCents: 999 });
    const { controller, remote } = forUser(USER_A);
    await controller.inspect();
    const state = controller.getState();
    expect(state.phase === 'offer' && state.accountHasSettings).toBe(true);
    await controller.move();
    expect((await remote.load()).settings.savingsTargetCents).toBe(999);
  });
});

describe('two accounts on one device', () => {
  it('imports the same device data into each account in turn; neither sees the other and re-importing is idempotent', async () => {
    const { server, local, storage, forUser } = setup();
    const device = countsOf(await local.load());

    const a = forUser(USER_A);
    await a.controller.inspect();
    await a.controller.move();
    const b = forUser(USER_B);
    await b.controller.inspect();
    expect(b.controller.getState().phase).toBe('offer'); // account A's answer never decides for B
    await b.controller.move();

    expect(readMark(storage, USER_A)).toBe('imported');
    expect(readMark(storage, USER_B)).toBe('imported');
    const aRows = await a.remote.load();
    const bRows = await b.remote.load();
    expect(countsOf(aRows)).toEqual(device);
    expect(countsOf(bRows)).toEqual(device);

    // Every stored row belongs to exactly one account, and no id is shared between them.
    for (const [table, rows] of server.tables) {
      const owned = rows as { id?: string; user_id: string }[];
      expect(owned.every((row) => row.user_id === USER_A || row.user_id === USER_B), table).toBe(true);
      if (table === 'occurrence_records' || table === 'settings') continue;
      const ids = owned.map((row) => row.id);
      expect(new Set(ids).size, `${table} ids are unique across accounts`).toBe(ids.length);
    }
    const idsOf = (data: FinanceData) => new Set([...data.accounts, ...data.bills, ...data.paychecks, ...data.spendLog].map((item) => item.id));
    const aIds = idsOf(aRows);
    for (const id of idsOf(bRows)) expect(aIds.has(id)).toBe(false);

    // Re-importing into either account again adds nothing.
    const rowTotal = [...server.tables.values()].reduce((sum, rows) => sum + rows.length, 0);
    const original = cloneData(await local.load());
    await a.remote.importData(original, { settings: false });
    await b.remote.importData(original, { settings: false });
    expect([...server.tables.values()].reduce((sum, rows) => sum + rows.length, 0)).toBe(rowTotal);
  });

  it('a device uuid that is account A\'s own row id is never reused for account B', async () => {
    const data = deviceData();
    const uuid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const withUuid: FinanceData = { ...data, spendLog: [{ ...data.spendLog[0]!, id: uuid }] };
    const { server, forUser } = setup({ data: withUuid });
    const a = forUser(USER_A);
    await a.controller.inspect();
    await a.controller.move();
    const b = forUser(USER_B);
    await b.controller.inspect();
    await b.controller.move();
    const rows = (server.tables.get('spend_logs') ?? []) as { id: string; user_id: string }[];
    expect(rows.filter((row) => row.id === uuid).length).toBeLessThanOrEqual(1);
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    expect(rows.length).toBe(2);
  });
});

describe('helpers', () => {
  it('describes counts in plain words', () => {
    expect(describeCounts({ accounts: 1, bills: 3, paychecks: 2, setAsides: 0, records: 0, spendLog: 0 })).toBe('1 account, 3 bills and 2 paychecks');
    expect(describeCounts({ accounts: 0, bills: 1, paychecks: 0, setAsides: 0, records: 0, spendLog: 0 })).toBe('1 bill');
    expect(describeCounts({ accounts: 0, bills: 0, paychecks: 0, setAsides: 0, records: 0, spendLog: 0 })).toBe('');
  });
  it('keys the answer per account', () => {
    expect(importKey(USER_A)).not.toBe(importKey(USER_B));
  });
});
