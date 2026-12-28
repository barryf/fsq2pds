import { getBoard } from "./lib/board.ts";

interface Env {
  LDBWS_URL: string;
  LDBWS_API_KEY: string; // secret
  FROM: string;
  TO: string;
}

export default {
  async fetch(request, env): Promise<Response> {
    if (new URL(request.url).pathname !== "/api/trains") return new Response("Not found", { status: 404 });
    const headers = { "cache-control": "no-store" };
    try {
      if (!env.LDBWS_API_KEY) throw new Error("LDBWS_API_KEY is not set");
      const board = await getBoard({ url: env.LDBWS_URL, apiKey: env.LDBWS_API_KEY, from: env.FROM, to: env.TO });
      return Response.json(board, { headers });
    } catch (err) {
      console.error(JSON.stringify({ message: "board fetch failed", error: String(err) }));
      return Response.json({ error: "Live data unavailable" }, { status: 502, headers });
    }
  },
} satisfies ExportedHandler<Env>;
