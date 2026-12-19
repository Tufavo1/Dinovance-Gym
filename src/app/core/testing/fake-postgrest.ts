/**
 * Cliente PostgREST falso para pruebas (solo pruebas). Imita lo que importa para la paginación: las filas
 * llegan ya en el orden de la consulta, `.range(a, b)` devuelve ese tramo y NINGUNA respuesta pasa de
 * `maxRows` filas (el `max_rows = 1000` de la API de Supabase), pida lo que pida `.limit()`.
 * Los filtros (`gte`, `eq`, `in`…) no filtran: se anotan en `calls` para poder comprobarlos.
 */
export interface FakeCall {
  /** Tabla (`from`) o función (`rpc`). */
  target: string;
  kind: 'from' | 'rpc';
  select?: string;
  args?: unknown;
  filters: string[];
  range?: [number, number];
  limit?: number;
  /** Cuerpo de un upsert/insert/update. */
  payload?: unknown;
  method?: string;
}

export interface FakePostgrest {
  from(table: string): FakeBuilder;
  rpc(name: string, args?: unknown): FakeBuilder;
  calls: FakeCall[];
}

type Reply = { data: unknown; error: { message: string; code?: string } | null; status: number };
type FakeBuilder = Record<string, (...a: unknown[]) => FakeBuilder> & PromiseLike<Reply>;

export type FakeSource = unknown[] | ((call: FakeCall) => Reply | unknown[]);

export function fakePostgrest(sources: Record<string, FakeSource>, maxRows = 1000): FakePostgrest {
  const calls: FakeCall[] = [];
  const make = (kind: 'from' | 'rpc', target: string, args?: unknown): FakeBuilder => {
    const call: FakeCall = { target, kind, filters: [], args };
    calls.push(call);
    const resolve = (): Reply => {
      const src = sources[target];
      if (src === undefined) return { data: null, error: { message: `sin fuente ${target}` }, status: 404 };
      const out = typeof src === 'function' ? src(call) : src;
      if (!Array.isArray(out)) return out;
      const [from, to] = call.range ?? [0, (call.limit ?? maxRows) - 1];
      return { data: out.slice(from, Math.min(to + 1, from + maxRows)), error: null, status: 200 };
    };
    const builder: Record<string, unknown> = {
      then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(resolve()).then(ok, bad),
      select: (cols: unknown) => ((call.select = String(cols)), builder),
      range: (a: unknown, b: unknown) => ((call.range = [Number(a), Number(b)]), builder),
      limit: (n: unknown) => ((call.limit = Number(n)), builder),
      maybeSingle: () => builder,
      upsert: (rows: unknown) => ((call.method = 'upsert'), (call.payload = rows), builder),
      insert: (rows: unknown) => ((call.method = 'insert'), (call.payload = rows), builder),
      update: (rows: unknown) => ((call.method = 'update'), (call.payload = rows), builder),
    };
    for (const f of ['gte', 'lte', 'lt', 'gt', 'eq', 'neq', 'in', 'is', 'not', 'or', 'order', 'contains']) {
      builder[f] = (...a: unknown[]) => (call.filters.push(`${f}(${a.map(String).join(',')})`), builder);
    }
    return builder as unknown as FakeBuilder;
  };
  return {
    calls,
    from: (t) => make('from', t),
    rpc: (n, a) => make('rpc', n, a),
  };
}
