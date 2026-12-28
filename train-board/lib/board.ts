import { makeTrain, type Board } from "./status.ts";

export interface Config {
  url: string; // GetDepBoardWithDetails endpoint, without the station code
  apiKey: string;
  from: string;
  to: string;
}

// The parts of National Rail's LDBWS response used here.
interface Service {
  std?: string;
  etd?: string;
  platform?: string | null;
  isCancelled?: boolean;
  filterLocationCancelled?: boolean; // runs, but no longer calls at `to`
}
interface Response_ {
  locationName?: string;
  filterLocationName?: string;
  trainServices?: Service[] | null;
}

export async function getBoard(config: Config): Promise<Board> {
  const url = new URL(`${config.url.replace(/\/$/, "")}/${config.from}`);
  url.search = new URLSearchParams({ numRows: "5", filterCrs: config.to, filterType: "to" }).toString();

  const res = await fetch(url, {
    headers: { "x-apikey": config.apiKey, accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    // Shared across viewers, so page refreshes can't run up API usage.
    cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 20, "300-599": -1 } },
  } as RequestInit);
  if (!res.ok) throw new Error(`National Rail API returned ${res.status}`);

  const data = (await res.json()) as Response_;
  // An empty board still names its station; anything else isn't a board.
  if (!data.locationName) throw new Error("National Rail API returned an unexpected response");

  return {
    from: data.locationName,
    to: data.filterLocationName ?? config.to,
    trains: (data.trainServices ?? [])
      .filter((s) => /^\d\d:\d\d$/.test(s.std ?? ""))
      .map((s) =>
        makeTrain(
          s.std!,
          s.isCancelled || s.filterLocationCancelled ? "Cancelled" : (s.etd ?? ""),
          s.platform ?? null,
        ),
      ),
  };
}
