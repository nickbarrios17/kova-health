/** Claude como entrenador (docs/mcp.md): el permiso de edición y los cambios que hizo el conector. */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface ConnectorChange {
  id: string;
  target: 'meal_item' | 'routine' | 'set';
  title: string;
  reason: string | null;
  created_at: string;
  undone_at: string | null;
}

interface Deps {
  sb: SupabaseClient;
  call: <R extends { data: unknown; error: unknown }>(p: PromiseLike<R>) => Promise<NonNullable<R['data']>>;
}

export function createConnector({ sb, call }: Deps) {
  return {
    /** Hay alguna aplicación conectada a esta cuenta por OAuth. */
    connected: async () => ((await call(sb.auth.oauth.listGrants())) as unknown[]).length > 0,
    canEdit: async () => {
      const rows = (await call(sb.from('connector_settings').select('can_edit').limit(1))) as Array<{ can_edit: boolean }>;
      return rows[0]?.can_edit ?? false;
    },
    setCanEdit: async (on: boolean) => {
      const done = (await call(sb.from('connector_settings').update({ can_edit: on }).not('user_id', 'is', null).select('user_id'))) as unknown[];
      if (!done.length) await call(sb.from('connector_settings').insert({ can_edit: on }).select('user_id'));
    },
    changes: (limit = 50) =>
      call(sb.from('connector_changes').select('id, target, title, reason, created_at, undone_at')
        .order('created_at', { ascending: false }).limit(limit)) as Promise<ConnectorChange[]>,
    /** VERSION_CONFLICT cuando lo mismo se cambió después. */
    undo: (id: string) => call(sb.rpc('connector_undo', { p_change: id })),
  };
}
