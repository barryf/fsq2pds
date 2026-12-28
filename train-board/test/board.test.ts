import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { getBoard } from "../lib/board.ts";
import { makeTrain, minutesBetween } from "../lib/status.ts";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const config = { url: "https://api.test/GetDepBoardWithDetails/", apiKey: "k", from: "WLW", to: "KGX" };
const stub = (body: unknown, status = 200) => {
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return Response.json(body, { status });
  }) as typeof fetch;
  return calls;
};

test("status wording", () => {
  assert.equal(makeTrain("08:15", "On time", "1").status, "ontime");
  const late = makeTrain("08:15", "08:27", "1");
  assert.deepEqual([late.status, late.minutesLate, late.expected], ["late", 12, "08:27"]);
  assert.equal(makeTrain("08:15", "08:15", null).status, "ontime");
  assert.equal(makeTrain("08:15", "Delayed", null).status, "delayed");
  assert.equal(makeTrain("08:15", "Cancelled", null).status, "cancelled");
  for (const odd of ["", "No report"]) assert.equal(makeTrain("08:15", odd, null).status, "unknown");
});

test("lateness across midnight", () => {
  assert.equal(makeTrain("23:55", "00:07", null).minutesLate, 12);
  assert.equal(minutesBetween("00:05", "23:58"), -7);
});

test("requests and maps the board", async () => {
  const calls = stub({
    locationName: "Welwyn North", filterLocationName: "London Kings Cross",
    trainServices: [
      { std: "08:15", etd: "08:27", platform: "1", isCancelled: false },
      { std: "08:45", etd: "On time", filterLocationCancelled: true },
    ],
  });
  const board = await getBoard(config);
  assert.equal(calls[0].url, "https://api.test/GetDepBoardWithDetails/WLW?numRows=5&filterCrs=KGX&filterType=to");
  assert.equal((calls[0].init.headers as Record<string, string>)["x-apikey"], "k");
  assert.deepEqual(board.trains.map((t) => [t.due, t.status, t.minutesLate]), [["08:15", "late", 12], ["08:45", "cancelled", 0]]);
});

test("empty board is not an error, but bad responses are", async () => {
  stub({ locationName: "Welwyn North", trainServices: null });
  assert.deepEqual((await getBoard(config)).trains, []);
  stub({});
  await assert.rejects(getBoard(config), /unexpected/);
  stub({}, 401);
  await assert.rejects(getBoard(config), /401/);
});
